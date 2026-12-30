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
    public DbSet<SavedWorkspace> SavedWorkspaces => Set<SavedWorkspace>();
    public DbSet<RequestHistoryEntry> RequestHistory => Set<RequestHistoryEntry>();
    public DbSet<McpSavedServers> McpSavedServers => Set<McpSavedServers>();
    public DbSet<McpProtocolLog> McpProtocolLogs => Set<McpProtocolLog>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WorkspacePreference>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Id).UseIdentityByDefaultColumn();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Username).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().Property(x => x.NormalizedUsername).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().HasIndex(x => x.NormalizedUsername).IsUnique();
        modelBuilder.Entity<SavedWorkspace>(workspace =>
        {
            workspace.HasKey(w => w.OwnerId);
            workspace.Property(w => w.OwnerId).ValueGeneratedNever();
            workspace.Property(w => w.Revision).IsConcurrencyToken();
            workspace.HasOne<OwnerAccount>().WithOne().HasForeignKey<SavedWorkspace>(w => w.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<RequestHistoryEntry>(history =>
        {
            history.HasKey(h => h.Id);
            history.Property(h => h.Id).ValueGeneratedNever();
            history.Property(h => h.Method).HasMaxLength(10);
            history.Property(h => h.Destination).HasMaxLength(4096);
            history.Property(h => h.Error).HasMaxLength(100);
            history.Property(h => h.RunId).HasMaxLength(64);
            history.HasIndex(h => new { h.OwnerId, h.CreatedAt });
            history.HasOne<OwnerAccount>().WithMany().HasForeignKey(h => h.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<McpSavedServers>(servers =>
        {
            servers.HasKey(s => s.OwnerId);
            servers.Property(s => s.OwnerId).ValueGeneratedNever();
            servers.Property(s => s.Revision).IsConcurrencyToken();
            servers.HasOne<OwnerAccount>().WithOne().HasForeignKey<McpSavedServers>(s => s.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<McpProtocolLog>(log =>
        {
            log.HasKey(l => l.Id);
            log.Property(l => l.Id).ValueGeneratedNever();
            log.Property(l => l.ConnectionId).HasMaxLength(64);
            log.Property(l => l.Operation).HasMaxLength(40);
            log.Property(l => l.Status).HasMaxLength(20);
            log.HasIndex(l => new { l.OwnerId, l.CreatedAt });
            log.HasOne<OwnerAccount>().WithMany().HasForeignKey(l => l.OwnerId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
public sealed class WorkspacePreference
{
    public int Id { get; set; }
    public string Theme { get; set; } = "dark";
    public DateTimeOffset UpdatedAt { get; set; }
}
