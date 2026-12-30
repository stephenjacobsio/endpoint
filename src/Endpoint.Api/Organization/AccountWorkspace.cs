using Endpoint.Api.Data;
using Endpoint.Api.Demo;
using Endpoint.Api.Mcp;
using Endpoint.Api.Rest;
using Microsoft.EntityFrameworkCore;

namespace Endpoint.Api.Organization;

public sealed class AccountWorkspace
{
    public int OwnerId { get; set; }
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string NormalizedName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public bool IsInitial { get; set; }
}

public readonly record struct WorkspaceScope(int OwnerId, Guid WorkspaceId);
public sealed record AccountWorkspaceInfo(Guid Id, string Name);
public sealed record WorkspaceName(string? Name);

public sealed class AccountWorkspaceStore(EndpointDbContext db, DeploymentMode mode)
{
    private IQueryable<AccountWorkspace> Owned(int ownerId) =>
        db.AccountWorkspaces.Where(w => w.OwnerId == ownerId);

    public async Task<AccountWorkspaceInfo[]> ListAsync(int ownerId, CancellationToken ct)
    {
        await EnsureInitialAsync(ownerId, ct);
        return await Owned(ownerId).AsNoTracking().OrderBy(w => w.CreatedAt).ThenBy(w => w.Id)
            .Select(w => new AccountWorkspaceInfo(w.Id, w.Name)).ToArrayAsync(ct);
    }

    public async Task<bool> ExistsAsync(WorkspaceScope scope, CancellationToken ct) =>
        await Owned(scope.OwnerId).AnyAsync(w => w.Id == scope.WorkspaceId, ct);

    public async Task<AccountWorkspaceInfo> CreateAsync(int ownerId, string? name, CancellationToken ct)
    {
        var validated = ValidateName(name);
        await EnsureInitialAsync(ownerId, ct);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockOwnerAsync(ownerId, ct);
        if (await Owned(ownerId).CountAsync(ct) >= (mode.PublicDemo ? 5 : 20))
            throw new WorkspaceValidationException(mode.PublicDemo ? "Public demo limit: five workspaces." : "Workspace limit: 20 workspaces.");
        await CheckUniqueNameAsync(ownerId, validated, null, ct);
        var workspace = NewWorkspace(ownerId, validated);
        db.AccountWorkspaces.Add(workspace);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(workspace.Id, workspace.Name);
    }

    public async Task<AccountWorkspaceInfo?> RenameAsync(WorkspaceScope scope, string? name, CancellationToken ct)
    {
        var validated = ValidateName(name);
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockOwnerAsync(scope.OwnerId, ct);
        var workspace = await Owned(scope.OwnerId).SingleOrDefaultAsync(w => w.Id == scope.WorkspaceId, ct);
        if (workspace is null) return null;
        await CheckUniqueNameAsync(scope.OwnerId, validated, workspace.Id, ct);
        workspace.Name = validated;
        workspace.NormalizedName = validated.ToUpperInvariant();
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(workspace.Id, workspace.Name);
    }

    public async Task<bool> DeleteAsync(WorkspaceScope scope, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockOwnerAsync(scope.OwnerId, ct);
        if (!await ExistsAsync(scope, ct)) return false;
        if (await Owned(scope.OwnerId).CountAsync(ct) <= 1)
            throw new WorkspaceValidationException("Keep at least one workspace. Create another before deleting this one.");
        // Composite foreign keys cascade only this workspace's documents, history and logs.
        await Owned(scope.OwnerId).Where(w => w.Id == scope.WorkspaceId).ExecuteDeleteAsync(ct);
        await transaction.CommitAsync(ct);
        return true;
    }

    private async Task EnsureInitialAsync(int ownerId, CancellationToken ct)
    {
        if (await Owned(ownerId).AnyAsync(ct)) return;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await LockOwnerAsync(ownerId, ct);
        if (!await Owned(ownerId).AnyAsync(ct))
        {
            db.AccountWorkspaces.Add(NewWorkspace(ownerId, "Default workspace", true));
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
    }

    // Serialize name/limit/last-workspace decisions across all sessions for this account.
    private Task LockOwnerAsync(int ownerId, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""SELECT "Id" FROM "OwnerAccounts" WHERE "Id" = {ownerId} FOR UPDATE""", ct);

    private async Task CheckUniqueNameAsync(int ownerId, string name, Guid? exceptId, CancellationToken ct)
    {
        var normalized = name.ToUpperInvariant();
        if (await Owned(ownerId).AnyAsync(w => w.NormalizedName == normalized && w.Id != exceptId, ct))
            throw new WorkspaceValidationException("Workspace names must be unique.");
    }

    private static string ValidateName(string? name)
    {
        name = name?.Trim() ?? "";
        if (name.Length is < 1 or > 100 || name.Any(char.IsControl))
            throw new WorkspaceValidationException("Choose a workspace name between 1 and 100 characters.");
        return name;
    }

    private static AccountWorkspace NewWorkspace(int ownerId, string name, bool initial = false) =>
        new() { OwnerId = ownerId, Id = Guid.NewGuid(), Name = name, NormalizedName = name.ToUpperInvariant(),
            CreatedAt = DateTimeOffset.UtcNow, IsInitial = initial };
}

public sealed class WorkspaceScopeFilter : IEndpointFilter
{
    private static readonly object ScopeKey = new();

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext invocation, EndpointFilterDelegate next)
    {
        var context = invocation.HttpContext;
        var ownerId = OrganizationEndpoints.OwnerId(context);
        var store = context.RequestServices.GetRequiredService<AccountWorkspaceStore>();
        var ct = context.RequestAborted;
        Guid workspaceId;
        if (context.Request.Headers.TryGetValue("X-Endpoint-Workspace", out var header))
        {
            if (header.Count != 1 || !Guid.TryParse(header[0], out workspaceId))
                return Results.BadRequest(new { error = "Invalid workspace ID." });
            if (!await store.ExistsAsync(new(ownerId, workspaceId), ct))
                return Results.NotFound(new { error = "Workspace not found." });
        }
        else
        {
            // Old clients select the oldest remaining workspace; scoped clients always send an ID.
            workspaceId = (await store.ListAsync(ownerId, ct))[0].Id;
        }
        context.Items[ScopeKey] = new WorkspaceScope(ownerId, workspaceId);
        return await next(invocation);
    }

    internal static WorkspaceScope GetScope(HttpContext context) => (WorkspaceScope)context.Items[ScopeKey]!;
}

internal static class AccountWorkspaceEndpoints
{
    internal static void MapAccountWorkspaces(this WebApplication app)
    {
        var group = app.MapGroup("/api/workspaces").RequireAuthorization();
        group.MapGet("", async (HttpContext context, AccountWorkspaceStore store, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(await store.ListAsync(OrganizationEndpoints.OwnerId(context), ct));
        });
        group.MapPost("", async (HttpContext context, WorkspaceName input, AccountWorkspaceStore store, CancellationToken ct) =>
        {
            try { return Results.Ok(await store.CreateAsync(OrganizationEndpoints.OwnerId(context), input.Name, ct)); }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        });
        group.MapPut("/{id:guid}", async (HttpContext context, Guid id, WorkspaceName input, AccountWorkspaceStore store, CancellationToken ct) =>
        {
            try
            {
                var renamed = await store.RenameAsync(new(OrganizationEndpoints.OwnerId(context), id), input.Name, ct);
                return renamed is null ? Results.NotFound(new { error = "Workspace not found." }) : Results.Ok(renamed);
            }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        });
        group.MapDelete("/{id:guid}", async (HttpContext context, Guid id, AccountWorkspaceStore store,
            RequestRunner runner, McpConnectionRegistry mcp, CancellationToken ct) =>
        {
            var workspace = new WorkspaceScope(OrganizationEndpoints.OwnerId(context), id);
            try
            {
                if (!await store.DeleteAsync(workspace, ct)) return Results.NotFound(new { error = "Workspace not found." });
                runner.CancelWorkspace(workspace);
                await mcp.DisconnectWorkspaceAsync(workspace);
                return Results.Ok(new { deleted = true });
            }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        });
    }
}
