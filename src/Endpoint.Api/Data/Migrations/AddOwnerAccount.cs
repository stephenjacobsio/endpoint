using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

namespace Endpoint.Api.Data.Migrations;

[DbContext(typeof(EndpointDbContext))]
[Migration("20261226000100_AddOwnerAccount")]
public sealed class AddOwnerAccount : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "OwnerAccounts", columns: columns => new
        {
            Id = columns.Column<int>(type: "integer", nullable: false),
            Username = columns.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
            NormalizedUsername = columns.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
            PasswordHash = columns.Column<string>(type: "text", nullable: false)
        }, constraints: constraints =>
        {
            constraints.PrimaryKey("PK_OwnerAccounts", x => x.Id);
            constraints.CheckConstraint("CK_OwnerAccounts_SingleOwner", "\"Id\" = 1");
        });
    }
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.DropTable("OwnerAccounts");
    protected override void BuildTargetModel(ModelBuilder modelBuilder) => OwnerSchemaModel.Build(modelBuilder);
}
internal static class OwnerSchemaModel
{
    internal static void Build(ModelBuilder modelBuilder)
    {
        modelBuilder.HasAnnotation("ProductVersion", "10.0.11")
            .HasAnnotation("Relational:MaxIdentifierLength", 63)
            .HasAnnotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn);
        modelBuilder.Entity("Endpoint.Api.Data.WorkspacePreference", entity =>
        {
            entity.Property<int>("Id").ValueGeneratedNever().HasColumnType("integer");
            entity.Property<string>("Theme").IsRequired().HasColumnType("text");
            entity.Property<DateTimeOffset>("UpdatedAt").HasColumnType("timestamp with time zone");
            entity.HasKey("Id");
            entity.ToTable("WorkspacePreferences");
        });
        modelBuilder.Entity("Endpoint.Api.Auth.OwnerAccount", entity =>
        {
            entity.Property<int>("Id").ValueGeneratedNever().HasColumnType("integer");
            entity.Property<string>("Username").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)");
            entity.Property<string>("NormalizedUsername").IsRequired().HasMaxLength(64).HasColumnType("character varying(64)");
            entity.Property<string>("PasswordHash").IsRequired().HasColumnType("text");
            entity.HasKey("Id");
            entity.ToTable("OwnerAccounts", table => table.HasCheckConstraint("CK_OwnerAccounts_SingleOwner", "\"Id\" = 1"));
        });
    }
}
