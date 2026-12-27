using System.Text;
using System.Text.Json;
using ModelContextProtocol;
using ModelContextProtocol.Client;

namespace Endpoint.Api.Mcp;

/// <summary> A live SDK session; operations are explicit, serial, limited to items actually discovered. </summary>
internal sealed class SdkMcpSession(
    McpClient client, HttpClientTransport transport, HttpClient http, McpDiscovery discovery) : IMcpSession
{
    private readonly SemaphoreSlim operations = new(1, 1);
    private readonly CancellationTokenSource lifetime = new();
    private int disposed;

    public McpDiscovery Discovery { get; } = discovery;

    public Task<McpOperationResult> CallToolAsync(string name, JsonElement args, CancellationToken ct)
    {
        if (!Discovery.Tools.Any(tool => tool.Name == name))
            throw new McpTransportException("Select a tool discovered from this server.");
        var arguments = ReadArguments(args);
        return ExecuteAsync(async token =>
        {
            var result = await client.CallToolAsync(name, arguments, cancellationToken: token);
            return BoundedResult(result, result.IsError == true);
        }, ct);
    }

    public Task<McpOperationResult> ReadResourceAsync(string uri, CancellationToken ct)
    {
        if (!Discovery.Resources.Any(resource => resource.Uri == uri))
            throw new McpTransportException("Select a resource discovered from this server.");
        return ExecuteAsync(async token =>
        {
            // This URI is sent as an MCP argument only. Endpoint never fetches resource URI destinations.
            var result = await client.ReadResourceAsync(uri, cancellationToken: token);
            return BoundedResult(result, false);
        }, ct);
    }

    public Task<McpOperationResult> GetPromptAsync(string name, JsonElement args, CancellationToken ct)
    {
        if (!Discovery.Prompts.Any(prompt => prompt.Name == name))
            throw new McpTransportException("Select a prompt discovered from this server.");
        var arguments = ReadArguments(args);
        return ExecuteAsync(async token =>
        {
            var result = await client.GetPromptAsync(name, arguments, cancellationToken: token);
            return BoundedResult(result, false);
        }, ct);
    }

    private async Task<McpOperationResult> ExecuteAsync(
        Func<CancellationToken, Task<McpOperationResult>> operation, CancellationToken ct)
    {
        if (Volatile.Read(ref disposed) != 0)
            throw new McpTransportException("Reconnect the MCP server before performing an operation.");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.Token);
        deadline.CancelAfter(TimeSpan.FromSeconds(20));
        bool entered = false;
        try
        {
            await operations.WaitAsync(deadline.Token);
            entered = true;
            return await operation(deadline.Token).WaitAsync(deadline.Token);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            if (deadline.IsCancellationRequested) deadline.Token.ThrowIfCancellationRequested();
            throw McpFailures.Safe(ex);
        }
        finally { if (entered) operations.Release(); }
    }

    private static IReadOnlyDictionary<string, object?> ReadArguments(JsonElement args)
    {
        var values = new Dictionary<string, object?>(StringComparer.Ordinal);
        if (args.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) return values;
        if (args.ValueKind != JsonValueKind.Object || Encoding.UTF8.GetByteCount(args.GetRawText()) > 32 * 1024)
            throw new McpTransportException("MCP arguments must be a JSON object no larger than 32 KiB.");
        foreach (var property in args.EnumerateObject())
        {
            if (values.Count >= 100 || property.Name.Length > 128 || property.Name.Any(char.IsControl) ||
                !values.TryAdd(property.Name, property.Value.Clone()))
                throw new McpTransportException("MCP arguments contain invalid or duplicate fields or exceed the field limit.");
        }
        return values;
    }

    private static McpOperationResult BoundedResult<T>(T result, bool isError)
    {
        var json = JsonSerializer.SerializeToElement(result, McpJsonUtilities.DefaultOptions);
        // Do not echo a partial string resembling JSON; the owner gets an explicit truncation indicator.
        if (Encoding.UTF8.GetByteCount(json.GetRawText()) > 256 * 1024)
            return new McpOperationResult(new { message = "Response exceeded Endpoint's 256 KiB display limit." }, isError, true);
        return new McpOperationResult(json, isError, false);
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        lifetime.Cancel();
        try
        {
            await client.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(3));
        }
        catch { /* No peer diagnostic text is logged or returned. */ }
        finally
        {
            http.Dispose();
            try { await transport.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2)); }
            catch { /* A closed transport needs no further action. */ }
        }
    }
}
