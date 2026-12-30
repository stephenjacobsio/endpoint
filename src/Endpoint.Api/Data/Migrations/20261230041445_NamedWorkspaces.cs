using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Endpoint.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class NamedWorkspaces : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_McpProtocolLogs_OwnerAccounts_OwnerId",
                table: "McpProtocolLogs");

            migrationBuilder.DropForeignKey(
                name: "FK_McpSavedServers_OwnerAccounts_OwnerId",
                table: "McpSavedServers");

            migrationBuilder.DropForeignKey(
                name: "FK_RequestHistory_OwnerAccounts_OwnerId",
                table: "RequestHistory");

            migrationBuilder.DropForeignKey(
                name: "FK_SavedWorkspaces_OwnerAccounts_OwnerId",
                table: "SavedWorkspaces");

            migrationBuilder.DropPrimaryKey(
                name: "PK_SavedWorkspaces",
                table: "SavedWorkspaces");

            migrationBuilder.DropIndex(
                name: "IX_RequestHistory_OwnerId_CreatedAt",
                table: "RequestHistory");

            migrationBuilder.DropPrimaryKey(
                name: "PK_McpSavedServers",
                table: "McpSavedServers");

            migrationBuilder.DropIndex(
                name: "IX_McpProtocolLogs_OwnerId_CreatedAt",
                table: "McpProtocolLogs");

            migrationBuilder.AddColumn<Guid>(
                name: "WorkspaceId",
                table: "SavedWorkspaces",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "WorkspaceId",
                table: "RequestHistory",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "WorkspaceId",
                table: "McpSavedServers",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "WorkspaceId",
                table: "McpProtocolLogs",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "AccountWorkspaces",
                columns: table => new
                {
                    OwnerId = table.Column<int>(type: "integer", nullable: false),
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    NormalizedName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    IsInitial = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AccountWorkspaces", x => new { x.OwnerId, x.Id });
                    table.ForeignKey(
                        name: "FK_AccountWorkspaces_OwnerAccounts_OwnerId",
                        column: x => x.OwnerId,
                        principalTable: "OwnerAccounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            // Assign each existing account a migration workspace; encrypted documents and history stay unchanged.
            migrationBuilder.Sql("""
                INSERT INTO "AccountWorkspaces" ("OwnerId", "Id", "Name", "NormalizedName", "CreatedAt", "IsInitial")
                SELECT "Id", gen_random_uuid(), 'Default workspace', 'DEFAULT WORKSPACE', now(), true
                FROM "OwnerAccounts";
                """);

            migrationBuilder.Sql("""
                UPDATE "SavedWorkspaces" SET "WorkspaceId" = w."Id"
                FROM "AccountWorkspaces" w
                WHERE w."OwnerId" = "SavedWorkspaces"."OwnerId";
                """);
            migrationBuilder.AlterColumn<Guid>(
                name: "WorkspaceId",
                table: "SavedWorkspaces",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.Sql("""
                UPDATE "RequestHistory" SET "WorkspaceId" = w."Id"
                FROM "AccountWorkspaces" w
                WHERE w."OwnerId" = "RequestHistory"."OwnerId";
                """);
            migrationBuilder.AlterColumn<Guid>(
                name: "WorkspaceId",
                table: "RequestHistory",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.Sql("""
                UPDATE "McpSavedServers" SET "WorkspaceId" = w."Id"
                FROM "AccountWorkspaces" w
                WHERE w."OwnerId" = "McpSavedServers"."OwnerId";
                """);
            migrationBuilder.AlterColumn<Guid>(
                name: "WorkspaceId",
                table: "McpSavedServers",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.Sql("""
                UPDATE "McpProtocolLogs" SET "WorkspaceId" = w."Id"
                FROM "AccountWorkspaces" w
                WHERE w."OwnerId" = "McpProtocolLogs"."OwnerId";
                """);
            migrationBuilder.AlterColumn<Guid>(
                name: "WorkspaceId",
                table: "McpProtocolLogs",
                type: "uuid",
                nullable: false,
                oldClrType: typeof(Guid),
                oldType: "uuid",
                oldNullable: true);

            migrationBuilder.AddPrimaryKey(
                name: "PK_SavedWorkspaces",
                table: "SavedWorkspaces",
                columns: new[] { "OwnerId", "WorkspaceId" });

            migrationBuilder.AddPrimaryKey(
                name: "PK_McpSavedServers",
                table: "McpSavedServers",
                columns: new[] { "OwnerId", "WorkspaceId" });

            migrationBuilder.CreateIndex(
                name: "IX_RequestHistory_OwnerId_WorkspaceId_CreatedAt",
                table: "RequestHistory",
                columns: new[] { "OwnerId", "WorkspaceId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_McpProtocolLogs_OwnerId_WorkspaceId_CreatedAt",
                table: "McpProtocolLogs",
                columns: new[] { "OwnerId", "WorkspaceId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_AccountWorkspaces_OwnerId_NormalizedName",
                table: "AccountWorkspaces",
                columns: new[] { "OwnerId", "NormalizedName" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_McpProtocolLogs_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "McpProtocolLogs",
                columns: new[] { "OwnerId", "WorkspaceId" },
                principalTable: "AccountWorkspaces",
                principalColumns: new[] { "OwnerId", "Id" },
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_McpSavedServers_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "McpSavedServers",
                columns: new[] { "OwnerId", "WorkspaceId" },
                principalTable: "AccountWorkspaces",
                principalColumns: new[] { "OwnerId", "Id" },
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_RequestHistory_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "RequestHistory",
                columns: new[] { "OwnerId", "WorkspaceId" },
                principalTable: "AccountWorkspaces",
                principalColumns: new[] { "OwnerId", "Id" },
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_SavedWorkspaces_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "SavedWorkspaces",
                columns: new[] { "OwnerId", "WorkspaceId" },
                principalTable: "AccountWorkspaces",
                principalColumns: new[] { "OwnerId", "Id" },
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // A downgrade must not discard workspace distinctions or merge data.
            migrationBuilder.Sql("""
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM "AccountWorkspaces" GROUP BY "OwnerId" HAVING COUNT(*) > 1)
                    THEN RAISE EXCEPTION 'Restore a pre-workspace backup instead of downgrading multi-workspace data.';
                    END IF;
                END $$;
                """);
            migrationBuilder.DropForeignKey(
                name: "FK_McpProtocolLogs_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "McpProtocolLogs");

            migrationBuilder.DropForeignKey(
                name: "FK_McpSavedServers_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "McpSavedServers");

            migrationBuilder.DropForeignKey(
                name: "FK_RequestHistory_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "RequestHistory");

            migrationBuilder.DropForeignKey(
                name: "FK_SavedWorkspaces_AccountWorkspaces_OwnerId_WorkspaceId",
                table: "SavedWorkspaces");

            migrationBuilder.DropTable(
                name: "AccountWorkspaces");

            migrationBuilder.DropPrimaryKey(
                name: "PK_SavedWorkspaces",
                table: "SavedWorkspaces");

            migrationBuilder.DropIndex(
                name: "IX_RequestHistory_OwnerId_WorkspaceId_CreatedAt",
                table: "RequestHistory");

            migrationBuilder.DropPrimaryKey(
                name: "PK_McpSavedServers",
                table: "McpSavedServers");

            migrationBuilder.DropIndex(
                name: "IX_McpProtocolLogs_OwnerId_WorkspaceId_CreatedAt",
                table: "McpProtocolLogs");

            migrationBuilder.DropColumn(
                name: "WorkspaceId",
                table: "SavedWorkspaces");

            migrationBuilder.DropColumn(
                name: "WorkspaceId",
                table: "RequestHistory");

            migrationBuilder.DropColumn(
                name: "WorkspaceId",
                table: "McpSavedServers");

            migrationBuilder.DropColumn(
                name: "WorkspaceId",
                table: "McpProtocolLogs");

            migrationBuilder.AddPrimaryKey(
                name: "PK_SavedWorkspaces",
                table: "SavedWorkspaces",
                column: "OwnerId");

            migrationBuilder.AddPrimaryKey(
                name: "PK_McpSavedServers",
                table: "McpSavedServers",
                column: "OwnerId");

            migrationBuilder.CreateIndex(
                name: "IX_RequestHistory_OwnerId_CreatedAt",
                table: "RequestHistory",
                columns: new[] { "OwnerId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_McpProtocolLogs_OwnerId_CreatedAt",
                table: "McpProtocolLogs",
                columns: new[] { "OwnerId", "CreatedAt" });

            migrationBuilder.AddForeignKey(
                name: "FK_McpProtocolLogs_OwnerAccounts_OwnerId",
                table: "McpProtocolLogs",
                column: "OwnerId",
                principalTable: "OwnerAccounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_McpSavedServers_OwnerAccounts_OwnerId",
                table: "McpSavedServers",
                column: "OwnerId",
                principalTable: "OwnerAccounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_RequestHistory_OwnerAccounts_OwnerId",
                table: "RequestHistory",
                column: "OwnerId",
                principalTable: "OwnerAccounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);

            migrationBuilder.AddForeignKey(
                name: "FK_SavedWorkspaces_OwnerAccounts_OwnerId",
                table: "SavedWorkspaces",
                column: "OwnerId",
                principalTable: "OwnerAccounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }
    }
}
