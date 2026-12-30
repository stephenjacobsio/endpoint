using Endpoint.Api.Mcp;

namespace Endpoint.Api.Demo;

/// <summary>Public installations have no trusted MCP target configured.</summary>
public sealed class DemoMcpTransport : IMcpTransport
{
    public const string ConnectionDisabled = "MCP connections and operations are disabled in the public demo. Self-host Endpoint to connect to real MCP servers.";

    public Task<IMcpSession> OpenAsync(McpServerConfig config, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        throw new McpTransportException(ConnectionDisabled);
    }
}
