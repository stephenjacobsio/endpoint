namespace Endpoint.Api.Mcp;

// Legacy EF entities only. Keep the original names and mappings so upgrades
// preserve encrypted records from previous releases and do not drop tables.
// No runtime stores, transports, SDK or API routes expose these records.
public sealed class McpSavedServers
{
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public long Revision { get; set; }
    public required string ProtectedDocument { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class McpProtocolLog
{
    public Guid Id { get; set; }
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public required string ConnectionId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public required string Operation { get; set; }
    public required string Status { get; set; }
    public double ElapsedMs { get; set; }
}
