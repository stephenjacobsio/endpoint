using System.Text;
using System.Text.Json;
using Endpoint.Api.Data;
using Endpoint.Api.Organization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Endpoint.Api.Mcp;

public sealed record McpServerSnapshot(long Revision, McpServerConfig[] Servers);
public sealed class McpConfigException(string message) : Exception(message);
public sealed class McpConflictException : Exception { }

public sealed class McpSavedServers
{
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public long Revision { get; set; }
    public required string ProtectedDocument { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>Encrypted owner configurations with optimistic revisions. Saving never contacts a server.</summary>
public sealed class McpServerStore(EndpointDbContext db, IDataProtectionProvider protection)
{
    private readonly IDataProtector protector = protection.CreateProtector("Endpoint.McpServers.v1");
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private const int MaxConfigBytes = 256 * 1024;

    public async Task<McpServerSnapshot> GetAsync(WorkspaceScope scope, CancellationToken ct)
    {
        var row = await db.McpSavedServers.AsNoTracking().SingleOrDefaultAsync(s => s.OwnerId == scope.OwnerId && s.WorkspaceId == scope.WorkspaceId, ct);
        if (row is not null) return Decode(row);

        McpServerConfig[] initial = [];
        row = new McpSavedServers
        {
            OwnerId = scope.OwnerId, WorkspaceId = scope.WorkspaceId,
            Revision = 1,
            ProtectedDocument = protector.Protect(ValidateAndSerialize(initial)),
            UpdatedAt = DateTimeOffset.UtcNow
        };
        db.McpSavedServers.Add(row);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.Entry(row).State = EntityState.Detached;
            row = await db.McpSavedServers.AsNoTracking().SingleAsync(s => s.OwnerId == scope.OwnerId && s.WorkspaceId == scope.WorkspaceId, ct);
            return Decode(row);
        }
        return new McpServerSnapshot(row.Revision, initial);
    }

    public async Task<McpServerSnapshot> SaveAsync(WorkspaceScope scope, McpServerSnapshot input, CancellationToken ct)
    {
        var servers = input.Servers is null ? null : RemoveUntouchedLegacyProfile(input.Servers);
        var json = ValidateAndSerialize(servers);
        var row = await db.McpSavedServers.SingleOrDefaultAsync(s => s.OwnerId == scope.OwnerId && s.WorkspaceId == scope.WorkspaceId, ct);
        if (row is null || row.Revision != input.Revision) throw new McpConflictException();
        row.ProtectedDocument = protector.Protect(json);
        row.Revision = checked(row.Revision + 1);
        row.UpdatedAt = DateTimeOffset.UtcNow;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw new McpConflictException(); }
        return new McpServerSnapshot(row.Revision, servers!);
    }

    private McpServerSnapshot Decode(McpSavedServers row)
    {
        var servers = JsonSerializer.Deserialize<McpServerConfig[]>(protector.Unprotect(row.ProtectedDocument), JsonOptions)
            ?? throw new InvalidOperationException("Saved MCP configurations cannot be decoded.");
        return new McpServerSnapshot(row.Revision, RemoveUntouchedLegacyProfile(servers));
    }

    // Match old shipped profiles exactly; preserve user-edited or user-created
    // configurations even if they use the same endpoint.
    private static McpServerConfig[] RemoveUntouchedLegacyProfile(McpServerConfig[] servers) =>
        servers.Where(server => server is null || server.Id != "local-mcp-demo" || server.Headers is not { Length: 0 } ||
            !((server.Name == "Local MCP Demo" && server.Url == "http://localhost:5001/mcp") ||
              (server.Name == "Public MCP Demo (simulated)" && server.Url == "https://api.example.test/mcp"))).ToArray();

    private static string ValidateAndSerialize(McpServerConfig[]? servers)
    {
        if (servers is null || servers.Length > 20 || servers.Any(s => s is null))
            throw new McpConfigException("Keep at most 20 valid MCP server configurations.");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var server in servers)
        {
            if (string.IsNullOrWhiteSpace(server.Id) || server.Id.Length > 64 ||
                server.Id.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_')) || !ids.Add(server.Id))
                throw new McpConfigException("MCP server IDs must be valid and unique.");
            if (string.IsNullOrWhiteSpace(server.Name) || server.Name.Length > 100 || server.Name.Any(char.IsControl) || !names.Add(server.Name.Trim()))
                throw new McpConfigException("MCP server names must be unique and between 1 and 100 characters.");
            if (string.IsNullOrWhiteSpace(server.Url) || server.Url.Length > 4096 ||
                !Uri.TryCreate(server.Url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") ||
                !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Fragment))
                throw new McpConfigException("Enter an absolute HTTP or HTTPS MCP URL without credentials or a fragment.");
            ValidateHeaders(server.Headers);
        }

        var json = JsonSerializer.Serialize(servers, JsonOptions);
        if (Encoding.UTF8.GetByteCount(json) > MaxConfigBytes)
            throw new McpConfigException("MCP configurations exceed 256 KiB.");
        return json;
    }

    private static void ValidateHeaders(WorkspaceKeyValue[]? headers)
    {
        if (headers is null || headers.Length > 50 || headers.Any(h => h is null))
            throw new McpConfigException("A server may contain at most 50 valid headers.");
        foreach (var header in headers)
        {
            if (header.Key is null || header.Value is null || header.Key.Length > 128 || header.Value.Length > 4096 ||
                header.Key.Any(char.IsControl) || header.Value.Any(c => c is '\r' or '\n' or '\0'))
                throw new McpConfigException("A saved MCP header is invalid or too long.");
        }
    }
}
