using Endpoint.Api.Data;
using Endpoint.Api.Rest;
using Microsoft.EntityFrameworkCore;

namespace Endpoint.Api.Organization;

public interface IRequestHistory
{
    Task<bool> RecordAsync(WorkspaceScope workspace, RestRequest request, RestResponse response, string? runId = null);
}

// A fresh scope is used for each write so the long-running runner does not hold a DbContext.
public sealed class HistoryStore(IServiceScopeFactory scopes, ILogger<HistoryStore> logger) : IRequestHistory
{
    private const int MaximumEntries = 100;
    private static readonly TimeSpan Retention = TimeSpan.FromDays(30);
    private readonly SemaphoreSlim writeGate = new(1, 1);

    public async Task<bool> RecordAsync(WorkspaceScope workspace, RestRequest request, RestResponse response, string? runId = null)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var acquired = false;
        try
        {
            await writeGate.WaitAsync(timeout.Token);
            acquired = true;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
            var now = DateTimeOffset.UtcNow;
            db.RequestHistory.Add(new RequestHistoryEntry
            {
                Id = Guid.NewGuid(), OwnerId = workspace.OwnerId, WorkspaceId = workspace.WorkspaceId, CreatedAt = now,
                Method = request.Method!, Destination = SafeOrigin(request.Url),
                StatusCode = response.StatusCode == 0 ? null : response.StatusCode,
                ElapsedMs = response.ElapsedMs, Error = SafeError(response), RunId = runId
            });
            await db.SaveChangesAsync(timeout.Token);
            await PruneAsync(db, workspace, now, timeout.Token);
            return true;
        }
        catch (Exception ex) when (ex is DbUpdateException or OperationCanceledException or Npgsql.NpgsqlException)
        {
            // Do not include request/response content or DB connection details in logs.
            logger.LogWarning("Request history could not be stored.");
            return false;
        }
        finally { if (acquired) writeGate.Release(); }
    }

    public async Task<HistoryEntry[]> ListAsync(WorkspaceScope workspace, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
        await writeGate.WaitAsync(ct);
        try
        {
            var now = DateTimeOffset.UtcNow;
            await PruneAsync(db, workspace, now, ct);
            return await db.RequestHistory.AsNoTracking()
                .Where(h => h.OwnerId == workspace.OwnerId && h.WorkspaceId == workspace.WorkspaceId && h.CreatedAt >= now - Retention)
                .OrderByDescending(h => h.CreatedAt).ThenByDescending(h => h.Id)
                .Take(MaximumEntries)
                .Select(h => new HistoryEntry(h.Id, h.CreatedAt, h.Method, h.Destination, h.StatusCode, h.ElapsedMs, h.Error, h.RunId))
                .ToArrayAsync(ct);
        }
        finally { writeGate.Release(); }
    }

    public async Task<int> ClearAsync(WorkspaceScope workspace, CancellationToken ct)
    {
        await writeGate.WaitAsync(ct);
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
            return await db.RequestHistory.Where(h => h.OwnerId == workspace.OwnerId && h.WorkspaceId == workspace.WorkspaceId).ExecuteDeleteAsync(ct);
        }
        finally { writeGate.Release(); }
    }

    private static async Task PruneAsync(EndpointDbContext db, WorkspaceScope workspace, DateTimeOffset now, CancellationToken ct)
    {
        await db.RequestHistory.Where(h => h.OwnerId == workspace.OwnerId && h.WorkspaceId == workspace.WorkspaceId && h.CreatedAt < now - Retention).ExecuteDeleteAsync(ct);
        var extraIds = db.RequestHistory.Where(h => h.OwnerId == workspace.OwnerId && h.WorkspaceId == workspace.WorkspaceId)
            .OrderByDescending(h => h.CreatedAt).ThenByDescending(h => h.Id)
            .Skip(MaximumEntries).Select(h => h.Id);
        await db.RequestHistory.Where(h => h.OwnerId == workspace.OwnerId && h.WorkspaceId == workspace.WorkspaceId && extraIds.Contains(h.Id)).ExecuteDeleteAsync(ct);
    }

    private static string SafeOrigin(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri)
            ? uri.GetComponents(UriComponents.SchemeAndServer, UriFormat.UriEscaped)
            : "[invalid destination]";

    private static string? SafeError(RestResponse response) =>
        response.StatusCode == 0
            ? response.Error?.Contains("timed out", StringComparison.OrdinalIgnoreCase) == true
                ? "Request timed out" : "Network or destination policy error"
            : response.StatusCode >= 400 ? "HTTP error" : null;
}
