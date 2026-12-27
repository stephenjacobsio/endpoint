using Microsoft.EntityFrameworkCore;
using Endpoint.Api.Auth;
using Endpoint.Api.Organization;

namespace Endpoint.Api.Data;

public sealed class EndpointDbContext(DbContextOptions<EndpointDbContext> options) : DbContext(options)
{
    public DbSet<WorkspacePreference> WorkspacePreferences => Set<WorkspacePreference>();
    public DbSet<OwnerAccount> OwnerAccounts => Set<OwnerAccount>();
    public DbSet<SavedWorkspace> SavedWorkspaces => Set<SavedWorkspace>();
    public DbSet<RequestHistoryEntry> RequestHistory => Set<RequestHistoryEntry>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WorkspacePreference>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Username).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().Property(x => x.NormalizedUsername).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().ToTable(t => t.HasCheckConstraint("CK_OwnerAccounts_SingleOwner", "\"Id\" = 1"));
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
    }
}
public sealed class WorkspacePreference
{
    public int Id { get; set; }
    public string Theme { get; set; } = "dark";
    public DateTimeOffset UpdatedAt { get; set; }
}
