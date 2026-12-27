using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Endpoint.Api.Data.Migrations;

[DbContext(typeof(EndpointDbContext))]
[Migration("20261226000200_AddOrganization")]
public sealed class AddOrganization : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "SavedWorkspaces", columns: columns => new
        {
            OwnerId = columns.Column<int>(type: "integer", nullable: false),
            Revision = columns.Column<long>(type: "bigint", nullable: false),
            ProtectedDocument = columns.Column<string>(type: "text", nullable: false),
            UpdatedAt = columns.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
        }, constraints: constraints =>
        {
            constraints.PrimaryKey("PK_SavedWorkspaces", x => x.OwnerId);
            constraints.ForeignKey("FK_SavedWorkspaces_OwnerAccounts_OwnerId", x => x.OwnerId,
                "OwnerAccounts", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateTable(name: "RequestHistory", columns: columns => new
        {
            Id = columns.Column<Guid>(type: "uuid", nullable: false),
            OwnerId = columns.Column<int>(type: "integer", nullable: false),
            CreatedAt = columns.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            Method = columns.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
            Destination = columns.Column<string>(type: "character varying(4096)", maxLength: 4096, nullable: false),
            StatusCode = columns.Column<int>(type: "integer", nullable: true),
            ElapsedMs = columns.Column<double>(type: "double precision", nullable: false),
            Error = columns.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
            RunId = columns.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true)
        }, constraints: constraints =>
        {
            constraints.PrimaryKey("PK_RequestHistory", x => x.Id);
            constraints.ForeignKey("FK_RequestHistory_OwnerAccounts_OwnerId", x => x.OwnerId,
                "OwnerAccounts", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateIndex("IX_RequestHistory_OwnerId_CreatedAt", "RequestHistory", new[] { "OwnerId", "CreatedAt" });
    }
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("RequestHistory");
        migrationBuilder.DropTable("SavedWorkspaces");
    }
    protected override void BuildTargetModel(ModelBuilder modelBuilder) => OrganizationSchemaModel.Build(modelBuilder);
}

internal static class OrganizationSchemaModel
{
    internal static void Build(ModelBuilder modelBuilder)
    {
        OwnerSchemaModel.Build(modelBuilder);
        modelBuilder.Entity("Endpoint.Api.Organization.SavedWorkspace", entity =>
        {
            entity.Property<int>("OwnerId").ValueGeneratedNever().HasColumnType("integer");
            entity.Property<long>("Revision").IsConcurrencyToken().HasColumnType("bigint");
            entity.Property<string>("ProtectedDocument").IsRequired().HasColumnType("text");
            entity.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone");
            entity.HasKey("OwnerId");
            entity.ToTable("SavedWorkspaces");
        });
        modelBuilder.Entity("Endpoint.Api.Organization.RequestHistoryEntry", entity =>
        {
            entity.Property<Guid>("Id").ValueGeneratedNever().HasColumnType("uuid");
            entity.Property<int>("OwnerId").HasColumnType("integer");
            entity.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone");
            entity.Property<string>("Method").IsRequired().HasMaxLength(10).HasColumnType("character varying(10)");
            entity.Property<string>("Destination").IsRequired().HasMaxLength(4096).HasColumnType("character varying(4096)");
            entity.Property<int?>("StatusCode").HasColumnType("integer");
            entity.Property<double>("ElapsedMs").HasColumnType("double precision");
            entity.Property<string>("Error").HasMaxLength(100).HasColumnType("character varying(100)");
            entity.Property<string>("RunId").HasMaxLength(64).HasColumnType("character varying(64)");
            entity.HasKey("Id");
            entity.HasIndex("OwnerId", "CreatedAt");
            entity.ToTable("RequestHistory");
        });
        modelBuilder.Entity("Endpoint.Api.Organization.SavedWorkspace", entity =>
            entity.HasOne("Endpoint.Api.Auth.OwnerAccount", null).WithOne()
                .HasForeignKey("Endpoint.Api.Organization.SavedWorkspace", "OwnerId").OnDelete(DeleteBehavior.Cascade).IsRequired());
        modelBuilder.Entity("Endpoint.Api.Organization.RequestHistoryEntry", entity =>
            entity.HasOne("Endpoint.Api.Auth.OwnerAccount", null).WithMany()
                .HasForeignKey("OwnerId").OnDelete(DeleteBehavior.Cascade).IsRequired());
    }
}
