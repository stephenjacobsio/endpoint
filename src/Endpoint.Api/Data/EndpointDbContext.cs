using Microsoft.EntityFrameworkCore;
using Endpoint.Api.Auth;

namespace Endpoint.Api.Data;

public sealed class EndpointDbContext(DbContextOptions<EndpointDbContext> options) : DbContext(options)
{
    public DbSet<WorkspacePreference> WorkspacePreferences => Set<WorkspacePreference>();
    public DbSet<OwnerAccount> OwnerAccounts => Set<OwnerAccount>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<WorkspacePreference>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Id).ValueGeneratedNever();
        modelBuilder.Entity<OwnerAccount>().Property(x => x.Username).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().Property(x => x.NormalizedUsername).HasMaxLength(64);
        modelBuilder.Entity<OwnerAccount>().ToTable(t => t.HasCheckConstraint("CK_OwnerAccounts_SingleOwner", "\"Id\" = 1"));
    }
}
public sealed class WorkspacePreference
{
    public int Id { get; set; }
    public string Theme { get; set; } = "dark";
    public DateTimeOffset UpdatedAt { get; set; }
}
