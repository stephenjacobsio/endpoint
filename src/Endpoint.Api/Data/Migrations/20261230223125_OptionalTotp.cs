using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Endpoint.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class OptionalTotp : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "LastTotpStep",
                table: "OwnerAccounts",
                type: "bigint",
                nullable: false,
                defaultValue: -1L);

            migrationBuilder.AddColumn<int>(
                name: "MfaFailedAttempts",
                table: "OwnerAccounts",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "MfaLockedUntil",
                table: "OwnerAccounts",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string[]>(
                name: "RecoveryCodeHashes",
                table: "OwnerAccounts",
                type: "text[]",
                nullable: false,
                defaultValue: new string[0]);

            migrationBuilder.AddColumn<int>(
                name: "SessionVersion",
                table: "OwnerAccounts",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "TotpProtectedSecret",
                table: "OwnerAccounts",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Never silently remove configured account protection on schema downgrade.
            migrationBuilder.Sql("""
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM "OwnerAccounts" WHERE "TotpProtectedSecret" IS NOT NULL) THEN
                        RAISE EXCEPTION 'Disable two-factor authentication on all accounts before downgrading.';
                    END IF;
                END $$;
                """);
            migrationBuilder.DropColumn(
                name: "LastTotpStep",
                table: "OwnerAccounts");

            migrationBuilder.DropColumn(
                name: "MfaFailedAttempts",
                table: "OwnerAccounts");

            migrationBuilder.DropColumn(
                name: "MfaLockedUntil",
                table: "OwnerAccounts");

            migrationBuilder.DropColumn(
                name: "RecoveryCodeHashes",
                table: "OwnerAccounts");

            migrationBuilder.DropColumn(
                name: "SessionVersion",
                table: "OwnerAccounts");

            migrationBuilder.DropColumn(
                name: "TotpProtectedSecret",
                table: "OwnerAccounts");
        }
    }
}
