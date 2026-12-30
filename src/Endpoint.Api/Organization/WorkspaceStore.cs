using System.Text.Json;
using Endpoint.Api.Data;
using Endpoint.Api.Demo;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Endpoint.Api.Organization;

// A single versioned aggregate keeps moves, deletes and related changes atomic.
// All request/environment fields, including credentials, are encrypted at rest.
public sealed class WorkspaceStore(EndpointDbContext db, IDataProtectionProvider protection, DeploymentMode mode)
{
    private readonly IDataProtector protector = protection.CreateProtector("Endpoint.WorkspaceDocument.v1");

    public async Task<WorkspaceSnapshot> GetAsync(int ownerId, CancellationToken ct)
    {
        var row = await db.SavedWorkspaces.AsNoTracking().SingleOrDefaultAsync(w => w.OwnerId == ownerId, ct);
        if (row is not null) return Decode(row);
        var initial = WorkspaceDefaults.Create(mode.PublicDemo);
        row = new SavedWorkspace
        {
            OwnerId = ownerId,
            Revision = 1,
            ProtectedDocument = protector.Protect(WorkspaceValidation.ValidateAndSerialize(initial)),
            UpdatedAt = DateTimeOffset.UtcNow
        };
        db.SavedWorkspaces.Add(row);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.Entry(row).State = EntityState.Detached;
            row = await db.SavedWorkspaces.AsNoTracking().SingleAsync(w => w.OwnerId == ownerId, ct);
            return Decode(row);
        }
        return new WorkspaceSnapshot(row.Revision, initial);
    }

    public async Task<WorkspaceSnapshot> SaveAsync(int ownerId, WorkspaceSnapshot input, CancellationToken ct)
    {
        var workspace = PrepareWorkspace(input.Workspace);
        var json = WorkspaceValidation.ValidateAndSerialize(workspace);
        var row = await db.SavedWorkspaces.SingleOrDefaultAsync(w => w.OwnerId == ownerId, ct);
        if (row is null || row.Revision != input.Revision) throw new WorkspaceConflictException();
        row.ProtectedDocument = protector.Protect(json);
        row.Revision = checked(row.Revision + 1);
        row.UpdatedAt = DateTimeOffset.UtcNow;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new WorkspaceConflictException(); }
        return new WorkspaceSnapshot(row.Revision, workspace);
    }

    private WorkspaceSnapshot Decode(SavedWorkspace row)
    {
        // Never reset a corrupt or undecryptable workspace silently.
        var json = protector.Unprotect(row.ProtectedDocument);
        var workspace = JsonSerializer.Deserialize<WorkspaceDocument>(json, WorkspaceValidation.JsonOptions)
            ?? throw new InvalidOperationException("Saved workspace cannot be decoded.");
        return new WorkspaceSnapshot(row.Revision, PrepareWorkspace(workspace));
    }

    private WorkspaceDocument PrepareWorkspace(WorkspaceDocument workspace)
    {
        var normalized = WorkspaceValidation.NormalizeEnvironmentVariables(workspace);
        return mode.PublicDemo ? WorkspaceDefaults.UpgradePublicDemo(normalized) : WorkspaceDefaults.RemovePrivatePlaceholderOrigins(normalized);
    }
}
