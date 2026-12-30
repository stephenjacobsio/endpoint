using Endpoint.Api.Organization;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Endpoint.Api.Mcp;

public sealed record McpConnectionInfo(string Id, McpDiscovery Discovery);
public sealed class McpConnectionException(string message, int statusCode = 400) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

/// <summary>Owns live MCP sessions; configs are durable, but connections and results are not.</summary>
public sealed class McpConnectionRegistry(IMcpTransport transport, IMcpProtocolLogStore logs, IHostApplicationLifetime lifetime, IServiceScopeFactory scopes) : BackgroundService
{
    private static readonly TimeSpan IdleTimeout = TimeSpan.FromMinutes(15);
    private readonly ConcurrentDictionary<string, Connection> connections = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim lifecycleGate = new(1, 1);

    public async Task<McpConnectionInfo> ConnectAsync(WorkspaceScope workspace, McpServerConfig configuration, CancellationToken ct)
    {
        await RemoveIdleConnectionsAsync(ct);
        await lifecycleGate.WaitAsync(ct);
        try
        {
            // Check inside the lifecycle lock so deletion cannot leave a late connection alive.
            await using var serviceScope = scopes.CreateAsyncScope();
            var workspaces = serviceScope.ServiceProvider.GetRequiredService<AccountWorkspaceStore>();
            if (!await workspaces.ExistsAsync(workspace, ct))
                throw new McpConnectionException("Workspace not found.", 404);
            var existing = connections.Values.FirstOrDefault(c => c.Workspace == workspace && c.ServerId == configuration.Id);
            if (existing is not null)
            {
                existing.Touch();
                return new McpConnectionInfo(existing.Id, existing.Session.Discovery);
            }
            if (connections.Values.Count(c => c.Workspace.OwnerId == workspace.OwnerId) >= 3)
                throw new McpConnectionException("Disconnect an MCP server before opening another (maximum three).", 409);

            var id = Guid.NewGuid().ToString("N");
            var timing = Stopwatch.StartNew();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.ApplicationStopping);
            timeout.CancelAfter(TimeSpan.FromSeconds(25));
            IMcpSession session;
            try { session = await transport.OpenAsync(configuration, timeout.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            { throw new McpConnectionException("MCP connection timed out or the service is stopping.", 504); }
            catch (McpTransportException ex)
            { throw new McpConnectionException(ex.Message, 502); }

            connections.TryAdd(id, new Connection(id, workspace, configuration.Id, Fingerprint(configuration), session));
            await logs.RecordAsync(workspace, id, "connect/discover", "ok", timing.Elapsed.TotalMilliseconds);
            return new McpConnectionInfo(id, session.Discovery);
        }
        finally { lifecycleGate.Release(); }
    }

    public Task<McpOperationResult> CallToolAsync(WorkspaceScope workspace, string id, string? name, JsonElement arguments, bool confirmed, CancellationToken ct)
    {
        if (!confirmed) throw new McpConnectionException("Confirm the exact tool and arguments before invoking it.");
        ValidateArguments(arguments);
        var connection = FindConnection(workspace, id);
        if (string.IsNullOrWhiteSpace(name) || !connection.Session.Discovery.Tools.Any(tool => tool.Name == name))
            throw new McpConnectionException("Select a tool discovered from this connection.");
        return ExecuteAsync(connection, "tools/call", (session, token) => session.CallToolAsync(name, arguments, token), ct);
    }

    public Task<McpOperationResult> ReadResourceAsync(WorkspaceScope workspace, string id, string? uri, CancellationToken ct)
    {
        var connection = FindConnection(workspace, id);
        if (string.IsNullOrWhiteSpace(uri) || uri.Length > 4096 || !connection.Session.Discovery.Resources.Any(resource => resource.Uri == uri))
            throw new McpConnectionException("Select a resource discovered from this connection.");
        return ExecuteAsync(connection, "resources/read", (session, token) => session.ReadResourceAsync(uri, token), ct);
    }

    public Task<McpOperationResult> GetPromptAsync(WorkspaceScope workspace, string id, string? name, JsonElement arguments, CancellationToken ct)
    {
        ValidateArguments(arguments);
        var connection = FindConnection(workspace, id);
        if (string.IsNullOrWhiteSpace(name) || !connection.Session.Discovery.Prompts.Any(prompt => prompt.Name == name))
            throw new McpConnectionException("Select a prompt discovered from this connection.");
        return ExecuteAsync(connection, "prompts/get", (session, token) => session.GetPromptAsync(name, arguments, token), ct);
    }

    public async Task<bool> DisconnectAsync(WorkspaceScope workspace, string id, CancellationToken ct)
    {
        await lifecycleGate.WaitAsync(ct);
        Connection? connection;
        try
        {
            if (!connections.TryGetValue(id, out connection) || connection.Workspace != workspace) return false;
            connections.TryRemove(id, out _);
        }
        finally { lifecycleGate.Release(); }

        await CloseAsync(connection);
        return true;
    }

    public Task DisconnectOwnerAsync(int ownerId) => DisconnectWhereAsync(c => c.Workspace.OwnerId == ownerId);

    public Task DisconnectWorkspaceAsync(WorkspaceScope workspace) => DisconnectWhereAsync(c => c.Workspace == workspace);

    private async Task DisconnectWhereAsync(Func<Connection, bool> predicate)
    {
        var owned = new List<Connection>();
        await lifecycleGate.WaitAsync();
        try
        {
            foreach (var connection in connections.Values.Where(predicate))
                if (connections.TryRemove(connection.Id, out var removed)) owned.Add(removed);
        }
        finally { lifecycleGate.Release(); }
        await Task.WhenAll(owned.Select(CloseAsync));
    }

    public async Task InvalidateChangedAsync(WorkspaceScope workspace, McpServerConfig[] saved, CancellationToken ct)
    {
        var fingerprints = saved.ToDictionary(s => s.Id, Fingerprint, StringComparer.Ordinal);
        var expired = new List<Connection>();
        await lifecycleGate.WaitAsync(ct);
        try
        {
            foreach (var connection in connections.Values.Where(c => c.Workspace == workspace))
            {
                if ((!fingerprints.TryGetValue(connection.ServerId, out var fingerprint) || fingerprint != connection.ConfigFingerprint) &&
                    connections.TryRemove(connection.Id, out var removed))
                    expired.Add(removed);
            }
        }
        finally { lifecycleGate.Release(); }
        foreach (var connection in expired) await CloseAsync(connection);
    }

    private Connection FindConnection(WorkspaceScope workspace, string id)
    {
        if (!connections.TryGetValue(id, out var connection) || connection.Workspace != workspace || connection.IsIdle)
            throw new McpConnectionException("MCP connection is unavailable or expired. Connect again.", 404);
        return connection;
    }

    private async Task<McpOperationResult> ExecuteAsync(Connection connection, string operation,
        Func<IMcpSession, CancellationToken, Task<McpOperationResult>> execute, CancellationToken ct)
    {
        if (!connection.Operations.Wait(0))
            throw new McpConnectionException("This MCP connection is already processing an operation.", 409);
        var timing = Stopwatch.StartNew();
        var status = "error";
        try
        {
            connection.Touch();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct, connection.Lifetime.Token, lifetime.ApplicationStopping);
            timeout.CancelAfter(TimeSpan.FromSeconds(30));
            timeout.Token.ThrowIfCancellationRequested();
            var result = await execute(connection.Session, timeout.Token);
            status = result.IsError ? "server-error" : "ok";
            return result;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            status = "cancelled";
            throw new McpConnectionException("MCP operation was cancelled or timed out.", 504);
        }
        catch (McpTransportException ex) { throw new McpConnectionException(ex.Message, 502); }
        finally
        {
            connection.Touch();
            connection.Operations.Release();
            await logs.RecordAsync(connection.Workspace, connection.Id, operation, status, timing.Elapsed.TotalMilliseconds);
        }
    }

    private static void ValidateArguments(JsonElement arguments)
    {
        if (arguments.ValueKind != JsonValueKind.Object || Encoding.UTF8.GetByteCount(arguments.GetRawText()) > 32 * 1024 ||
            arguments.EnumerateObject().Take(101).Count() > 100)
            throw new McpConnectionException("Arguments must be a JSON object of at most 32 KiB and 100 properties.");
    }

    private async Task RemoveIdleConnectionsAsync(CancellationToken ct)
    {
        var idle = new List<Connection>();
        await lifecycleGate.WaitAsync(ct);
        try
        {
            foreach (var entry in connections.Values.Where(c => c.IsIdle))
                if (connections.TryRemove(entry.Id, out var removed)) idle.Add(removed);
        }
        finally { lifecycleGate.Release(); }
        foreach (var entry in idle) await CloseAsync(entry);
    }

    private async Task CloseAsync(Connection connection)
    {
        connection.Lifetime.Cancel();
        var timing = Stopwatch.StartNew();
        // Cancellation asks any active call to finish before disposing its SDK session.
        var acquired = await connection.Operations.WaitAsync(TimeSpan.FromSeconds(5));
        try
        {
            await connection.Session.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(5));
            await logs.RecordAsync(connection.Workspace, connection.Id, "disconnect", "ok", timing.Elapsed.TotalMilliseconds);
        }
        catch (Exception)
        {
            await logs.RecordAsync(connection.Workspace, connection.Id, "disconnect", "error", timing.Elapsed.TotalMilliseconds);
        }
        finally { if (acquired) connection.Operations.Release(); }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken)) await RemoveIdleConnectionsAsync(stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        finally
        {
            var remaining = connections.Values.ToArray();
            connections.Clear();
            foreach (var connection in remaining) await CloseAsync(connection);
        }
    }

    private static string Fingerprint(McpServerConfig configuration) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(configuration)));

    private sealed class Connection(string id, WorkspaceScope workspace, string serverId, string fingerprint, IMcpSession session)
    {
        private long lastUsed = DateTimeOffset.UtcNow.UtcTicks;
        public string Id { get; } = id;
        public WorkspaceScope Workspace { get; } = workspace;
        public string ServerId { get; } = serverId;
        public string ConfigFingerprint { get; } = fingerprint;
        public IMcpSession Session { get; } = session;
        public SemaphoreSlim Operations { get; } = new(1, 1);
        public CancellationTokenSource Lifetime { get; } = new();
        public bool IsIdle => DateTimeOffset.UtcNow - new DateTimeOffset(Interlocked.Read(ref lastUsed), TimeSpan.Zero) >= IdleTimeout;
        public void Touch() => Interlocked.Exchange(ref lastUsed, DateTimeOffset.UtcNow.UtcTicks);
    }
}
