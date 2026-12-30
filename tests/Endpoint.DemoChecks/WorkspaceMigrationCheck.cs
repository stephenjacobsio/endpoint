using Endpoint.Api.Data;
using Endpoint.Api.Demo;
using Endpoint.Api.Mcp;
using Endpoint.Api.Organization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

internal static class WorkspaceMigrationCheck
{
    public static async Task RunAsync(string connection)
    {
        var options = new DbContextOptionsBuilder<EndpointDbContext>().UseNpgsql(connection).Options;
        var keys = Directory.CreateTempSubdirectory("endpoint-migration-keys");
        try
        {
            var protection = DataProtectionProvider.Create(keys);
            await using var db = new EndpointDbContext(options);
            // This command exclusively uses a new disposable database, never the normal installation.
            Check(!(await db.Database.GetAppliedMigrationsAsync()).Any(), "Migration check requires an empty disposable database.");
            await db.Database.MigrateAsync("20261230000100_AddMultipleAccounts");
            var now = DateTimeOffset.UtcNow;
            var documents = new Dictionary<int, (string RestDocument, string McpDocument)>();
            for (var owner = 1; owner <= 2; owner++)
            {
                var name = "migration-owner-" + owner;
                var rest = protection.CreateProtector("Endpoint.WorkspaceDocument.v1").Protect(
                    $$"""{"collections":[{"id":"legacy","name":"Legacy {{owner}}"}],"folders":[],"requests":[],"environments":[{"id":"env","name":"Legacy env","baseUrl":"https://example.org","variables":[{"name":"token","value":"secret-{{owner}}"}]}],"selectedEnvironmentId":"env"}""");
                var mcp = protection.CreateProtector("Endpoint.McpServers.v1").Protect(
                    $$"""[{"id":"legacy","name":"MCP {{owner}}","url":"https://example.org/mcp","headers":[]}]""");
                documents[owner] = (rest, mcp);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO "OwnerAccounts" ("Id", "Username", "NormalizedUsername", "PasswordHash")
                    VALUES ({owner}, {name}, {name.ToUpperInvariant()}, 'test-only');
                    INSERT INTO "SavedWorkspaces" ("OwnerId", "Revision", "ProtectedDocument", "UpdatedAt")
                    VALUES ({owner}, 7, {rest}, {now});
                    INSERT INTO "McpSavedServers" ("OwnerId", "Revision", "ProtectedDocument", "UpdatedAt")
                    VALUES ({owner}, 9, {mcp}, {now});
                    INSERT INTO "RequestHistory" ("Id", "OwnerId", "CreatedAt", "Method", "Destination", "ElapsedMs")
                    VALUES ({Guid.NewGuid()}, {owner}, {now}, 'GET', 'https://example.org', 12);
                    INSERT INTO "McpProtocolLogs" ("Id", "OwnerId", "ConnectionId", "CreatedAt", "Operation", "Status", "ElapsedMs")
                    VALUES ({Guid.NewGuid()}, {owner}, {name}, {now}, 'connect/discover', 'ok', 15);
                    """);
            }

            await db.Database.MigrateAsync();
            var workspaces = await db.AccountWorkspaces.AsNoTracking().OrderBy(w => w.OwnerId).ToArrayAsync();
            Check(workspaces.Length == 2 && workspaces.Select(w => w.Id).Distinct().Count() == 2, "One distinct workspace per account");
            foreach (var workspace in workspaces)
            {
                var owner = workspace.OwnerId;
                var scope = new WorkspaceScope(owner, workspace.Id);
                Check(workspace.Name == "Default workspace" && workspace.IsInitial, "Migration created the named default");
                var restRow = await db.SavedWorkspaces.AsNoTracking().SingleAsync(w => w.OwnerId == owner && w.WorkspaceId == workspace.Id);
                var mcpRow = await db.McpSavedServers.AsNoTracking().SingleAsync(w => w.OwnerId == owner && w.WorkspaceId == workspace.Id);
                Check(restRow.ProtectedDocument == documents[owner].RestDocument && restRow.Revision == 7, "REST ciphertext and revision preserved");
                Check(mcpRow.ProtectedDocument == documents[owner].McpDocument && mcpRow.Revision == 9, "MCP ciphertext and revision preserved");
                var rest = await new WorkspaceStore(db, protection, new DeploymentMode(false, true)).GetAsync(scope, default);
                var mcp = await new McpServerStore(db, protection).GetAsync(scope, default);
                Check(rest.Workspace.Collections.Single().Name == $"Legacy {owner}", "REST document can still decrypt");
                Check(rest.Workspace.Environments.Single().Variables.Any(v => v.Name == "token" && v.Value == $"secret-{owner}"), "Existing secret data preserved");
                Check(mcp.Servers.Single().Name == $"MCP {owner}", "MCP document can still decrypt");
                Check(await db.RequestHistory.CountAsync(h => h.OwnerId == owner && h.WorkspaceId == workspace.Id) == 1, "REST history preserved");
                Check(await db.McpProtocolLogs.CountAsync(h => h.OwnerId == owner && h.WorkspaceId == workspace.Id) == 1, "MCP logs preserved");
            }
            Console.WriteLine("PASS: existing accounts, encrypted documents, revisions and histories migrated without data loss.");
        }
        finally { keys.Delete(recursive: true); }
    }

    private static void Check(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }
}
