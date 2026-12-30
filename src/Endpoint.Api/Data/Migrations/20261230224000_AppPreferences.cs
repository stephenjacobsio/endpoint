using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Endpoint.Api.Data.Migrations;

public partial class AppPreferences : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(name: "Layout", table: "WorkspacePreferences", type: "text", nullable: false, defaultValue: "side");
        migrationBuilder.AddColumn<int>(name: "DefaultTimeoutSeconds", table: "WorkspacePreferences", type: "integer", nullable: false, defaultValue: 15);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "Layout", table: "WorkspacePreferences");
        migrationBuilder.DropColumn(name: "DefaultTimeoutSeconds", table: "WorkspacePreferences");
    }
}
