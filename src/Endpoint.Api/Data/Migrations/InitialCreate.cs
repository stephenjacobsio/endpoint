using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

namespace Endpoint.Api.Data.Migrations;

[DbContext(typeof(EndpointDbContext))]
[Migration("20261226000000_InitialCreate")]
public sealed class InitialCreate : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(name: "WorkspacePreferences", columns: columns => new {
            Id = columns.Column<int>(type: "integer", nullable: false),
            Theme = columns.Column<string>(type: "text", nullable: false),
            UpdatedAt = columns.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
        }, constraints: constraints => constraints.PrimaryKey("PK_WorkspacePreferences", x => x.Id));
    }
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.DropTable("WorkspacePreferences");
    protected override void BuildTargetModel(ModelBuilder modelBuilder)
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
    }
}
