using Endpoint.Api.Organization;
using Endpoint.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace Endpoint.Api.Mcp;

public sealed class McpProtocolLog
{
    public Guid Id { get; set; }
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public required string ConnectionId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public required string Operation { get; set; }
    public required string Status { get; set; }
    public double ElapsedMs { get; set; }
}
public sealed record McpLogEntry(Guid Id, DateTimeOffset CreatedAt, string Operation, string Status, double ElapsedMs);

// Only fixed operation/status labels and timings enter history. No URLs, headers, args, names or server messages.
public interface IMcpProtocolLogStore
{
    Task RecordAsync(WorkspaceScope workspace, string connectionId, string operation, string status, double elapsedMs);
    Task<McpLogEntry[]> ListAsync(WorkspaceScope workspace, string connectionId, CancellationToken ct);
}
public sealed class McpProtocolLogStore(IServiceScopeFactory scopes, ILogger<McpProtocolLogStore> logger) : IMcpProtocolLogStore
{
    private const int MaximumEntries = 100;
    private static readonly TimeSpan Retention = TimeSpan.FromDays(30);
    private readonly SemaphoreSlim writeGate = new(1, 1);

    public async Task RecordAsync(WorkspaceScope workspace, string connectionId, string operation, string status, double elapsedMs)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var acquired = false;
        try
        {
            await writeGate.WaitAsync(timeout.Token);
            acquired = true;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
            db.McpProtocolLogs.Add(new McpProtocolLog
            {
                Id = Guid.NewGuid(), OwnerId = workspace.OwnerId, WorkspaceId = workspace.WorkspaceId, ConnectionId = connectionId,
                CreatedAt = DateTimeOffset.UtcNow, Operation = operation, Status = status, ElapsedMs = elapsedMs
            });
            await db.SaveChangesAsync(timeout.Token);
            await PruneAsync(db, workspace, timeout.Token);
        }
        catch (Exception ex) when (ex is DbUpdateException or Npgsql.NpgsqlException or OperationCanceledException)
        {
            logger.LogWarning("Redacted MCP protocol history could not be saved.");
        }
        finally { if (acquired) writeGate.Release(); }
    }

    public async Task<McpLogEntry[]> ListAsync(WorkspaceScope workspace, string connectionId, CancellationToken ct)
    {
        await writeGate.WaitAsync(ct);
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
            await PruneAsync(db, workspace, ct);
            return await db.McpProtocolLogs.AsNoTracking()
                .Where(log => log.OwnerId == workspace.OwnerId && log.WorkspaceId == workspace.WorkspaceId && log.ConnectionId == connectionId)
                .OrderByDescending(log => log.CreatedAt).ThenByDescending(log => log.Id)
                .Take(MaximumEntries).Select(log => new McpLogEntry(log.Id, log.CreatedAt, log.Operation, log.Status, log.ElapsedMs))
                .ToArrayAsync(ct);
        }
        finally { writeGate.Release(); }
    }

    private static async Task PruneAsync(EndpointDbContext db, WorkspaceScope workspace, CancellationToken ct)
    {
        var cutoff = DateTimeOffset.UtcNow - Retention;
        await db.McpProtocolLogs.Where(log => log.OwnerId == workspace.OwnerId && log.WorkspaceId == workspace.WorkspaceId && log.CreatedAt < cutoff).ExecuteDeleteAsync(ct);
        var excessIds = db.McpProtocolLogs.Where(log => log.OwnerId == workspace.OwnerId && log.WorkspaceId == workspace.WorkspaceId)
            .OrderByDescending(log => log.CreatedAt).ThenByDescending(log => log.Id).Skip(MaximumEntries).Select(log => log.Id);
        await db.McpProtocolLogs.Where(log => log.OwnerId == workspace.OwnerId && log.WorkspaceId == workspace.WorkspaceId && excessIds.Contains(log.Id)).ExecuteDeleteAsync(ct);
    }
}
