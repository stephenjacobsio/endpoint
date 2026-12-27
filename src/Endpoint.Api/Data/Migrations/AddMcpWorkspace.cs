using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Endpoint.Api.Data.Migrations;

[DbContext(typeof(EndpointDbContext))]
[Migration("20261226000300_AddMcpWorkspace")]
public sealed class AddMcpWorkspace : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "McpSavedServers", columns: columns => new
        {
            OwnerId = columns.Column<int>(type: "integer", nullable: false),
            Revision = columns.Column<long>(type: "bigint", nullable: false),
            ProtectedDocument = columns.Column<string>(type: "text", nullable: false),
            UpdatedAt = columns.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
        }, constraints: constraints =>
        {
            constraints.PrimaryKey("PK_McpSavedServers", x => x.OwnerId);
            constraints.ForeignKey("FK_McpSavedServers_OwnerAccounts_OwnerId", x => x.OwnerId,
                "OwnerAccounts", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateTable(name: "McpProtocolLogs", columns: columns => new
        {
            Id = columns.Column<Guid>(type: "uuid", nullable: false),
            OwnerId = columns.Column<int>(type: "integer", nullable: false),
            ConnectionId = columns.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
            CreatedAt = columns.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
            Operation = columns.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
            Status = columns.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
            ElapsedMs = columns.Column<double>(type: "double precision", nullable: false)
        }, constraints: constraints =>
        {
            constraints.PrimaryKey("PK_McpProtocolLogs", x => x.Id);
            constraints.ForeignKey("FK_McpProtocolLogs_OwnerAccounts_OwnerId", x => x.OwnerId,
                "OwnerAccounts", "Id", onDelete: ReferentialAction.Cascade);
        });
        migrationBuilder.CreateIndex("IX_McpProtocolLogs_OwnerId_CreatedAt", "McpProtocolLogs", new[] { "OwnerId", "CreatedAt" });
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("McpProtocolLogs");
        migrationBuilder.DropTable("McpSavedServers");
    }
    protected override void BuildTargetModel(ModelBuilder modelBuilder) => McpSchemaModel.Build(modelBuilder);
}
internal static class McpSchemaModel
{
    internal static void Build(ModelBuilder modelBuilder)
    {
        OrganizationSchemaModel.Build(modelBuilder);
        modelBuilder.Entity("Endpoint.Api.Mcp.McpSavedServers", entity =>
        {
            entity.Property<int>("OwnerId").ValueGeneratedNever().HasColumnType("integer");
            entity.Property<long>("Revision").IsConcurrencyToken().HasColumnType("bigint");
            entity.Property<string>("ProtectedDocument").IsRequired().HasColumnType("text");
            entity.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone");
            entity.HasKey("OwnerId");
            entity.ToTable("McpSavedServers");
        });
        modelBuilder.Entity("Endpoint.Api.Mcp.McpProtocolLog", entity =>
        {
            entity.Property<Guid>("Id").ValueGeneratedNever().HasColumnType("uuid");
            entity.Property<int>("OwnerId").HasColumnType("integer");
            entity.Property<string>("ConnectionId").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)");
            entity.Property<DateTimeOffset>("CreatedAt").HasColumnType("timestamp with time zone");
            entity.Property<string>("Operation").IsRequired().HasMaxLength(40).HasColumnType("character varying(40)");
            entity.Property<string>("Status").IsRequired().HasMaxLength(20).HasColumnType("character varying(20)");
            entity.Property<double>("ElapsedMs").HasColumnType("double precision");
            entity.HasKey("Id");
            entity.HasIndex("OwnerId", "CreatedAt");
            entity.ToTable("McpProtocolLogs");
        });
        modelBuilder.Entity("Endpoint.Api.Mcp.McpSavedServers", entity =>
            entity.HasOne("Endpoint.Api.Auth.OwnerAccount", null).WithOne()
                .HasForeignKey("Endpoint.Api.Mcp.McpSavedServers", "OwnerId").OnDelete(DeleteBehavior.Cascade).IsRequired());
        modelBuilder.Entity("Endpoint.Api.Mcp.McpProtocolLog", entity =>
            entity.HasOne("Endpoint.Api.Auth.OwnerAccount", null).WithMany()
                .HasForeignKey("OwnerId").OnDelete(DeleteBehavior.Cascade).IsRequired());
    }
}
