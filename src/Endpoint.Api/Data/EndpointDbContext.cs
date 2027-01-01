using Microsoft.EntityFrameworkCore;
using Endpoint.Api.Auth;
using Endpoint.Api.Organization;
using Endpoint.Api.Mcp;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;

namespace Endpoint.Api.Data;

public sealed class EndpointDbContext(DbContextOptions<EndpointDbContext> options) : DbContext(options), IDataProtectionKeyContext
{
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();
    public DbSet<WorkspacePreference> WorkspacePreferences => Set<WorkspacePreference>();
    public DbSet<OwnerAccount> OwnerAccounts => Set<OwnerAccount>();
    public DbSet<AccountWorkspace> AccountWorkspaces => Set<AccountWorkspace>();
    public DbSet<SavedWorkspace> SavedWorkspaces => Set<SavedWorkspace>();
    public DbSet<RequestHistoryEntry> RequestHistory => Set<RequestHistoryEntry>();
    // Legacy schema only: preserving the original model prevents destructive migration changes.
    public DbSet<McpSavedServers> McpSavedServers => Set<McpSavedServers>();
    public DbSet<McpProtocolLog> McpProtocolLogs => Set<McpProtocolLog>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WorkspacePreference>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Id).UseIdentityByDefaultColumn();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Username).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().Property(x => x.NormalizedUsername).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().HasIndex(x => x.NormalizedUsername).IsUnique();
        modelBuilder.Entity<AccountWorkspace>(workspace =>
        {
            workspace.HasKey(w => new { w.OwnerId, w.Id });
            workspace.Property(w => w.Id).ValueGeneratedNever();
            workspace.Property(w => w.Name).HasMaxLength(100);
            workspace.Property(w => w.NormalizedName).HasMaxLength(100);
            workspace.HasIndex(w => new { w.OwnerId, w.NormalizedName }).IsUnique();
            workspace.HasOne<OwnerAccount>().WithMany().HasForeignKey(w => w.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<SavedWorkspace>(workspace =>
        {
            workspace.HasKey(w => new { w.OwnerId, w.WorkspaceId });
            workspace.Property(w => w.OwnerId).ValueGeneratedNever();
            workspace.Property(w => w.Revision).IsConcurrencyToken();
            workspace.HasOne<AccountWorkspace>().WithOne().HasForeignKey<SavedWorkspace>(w => new { w.OwnerId, w.WorkspaceId }).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<RequestHistoryEntry>(history =>
        {
            history.HasKey(h => h.Id);
            history.Property(h => h.Id).ValueGeneratedNever();
            history.Property(h => h.Method).HasMaxLength(10);
            history.Property(h => h.Destination).HasMaxLength(4096);
            history.Property(h => h.Error).HasMaxLength(100);
            history.Property(h => h.RunId).HasMaxLength(64);
            history.HasIndex(h => new { h.OwnerId, h.WorkspaceId, h.CreatedAt });
            history.HasOne<AccountWorkspace>().WithMany().HasForeignKey(h => new { h.OwnerId, h.WorkspaceId }).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<McpSavedServers>(servers =>
        {
            servers.HasKey(s => new { s.OwnerId, s.WorkspaceId });
            servers.Property(s => s.OwnerId).ValueGeneratedNever();
            servers.Property(s => s.Revision).IsConcurrencyToken();
            servers.HasOne<AccountWorkspace>().WithOne().HasForeignKey<McpSavedServers>(s => new { s.OwnerId, s.WorkspaceId }).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<McpProtocolLog>(log =>
        {
            log.HasKey(l => l.Id);
            log.Property(l => l.Id).ValueGeneratedNever();
            log.Property(l => l.ConnectionId).HasMaxLength(64);
            log.Property(l => l.Operation).HasMaxLength(40);
            log.Property(l => l.Status).HasMaxLength(20);
            log.HasIndex(l => new { l.OwnerId, l.WorkspaceId, l.CreatedAt });
            log.HasOne<AccountWorkspace>().WithMany().HasForeignKey(l => new { l.OwnerId, l.WorkspaceId }).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
public sealed class WorkspacePreference
{
    public int Id { get; set; }
    public string Theme { get; set; } = "dark";
    public string Layout { get; set; } = "side";
    public int DefaultTimeoutSeconds { get; set; } = 15;
    public DateTimeOffset UpdatedAt { get; set; }
}
