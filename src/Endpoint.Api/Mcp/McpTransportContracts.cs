using System.Text.Json;
using Endpoint.Api.Organization;

namespace Endpoint.Api.Mcp;

public sealed record McpServerConfig(string Id, string Name, string Url, WorkspaceKeyValue[] Headers);
public sealed record McpToolInfo(string Name, string? Description, JsonElement InputSchema);
public sealed record McpResourceInfo(string Uri, string Name, string? Description, string? MimeType);
public sealed record McpPromptArgument(string Name, string? Description, bool Required);
public sealed record McpPromptInfo(string Name, string? Description, McpPromptArgument[] Arguments);
public sealed record McpDiscovery(string ServerName, string ServerVersion, string? ProtocolVersion,
    JsonElement Capabilities, McpToolInfo[] Tools, McpResourceInfo[] Resources, McpPromptInfo[] Prompts,
    bool Truncated = false);
public sealed record McpOperationResult(object Content, bool IsError, bool Truncated);
public sealed class McpTransportException(string message) : Exception(message);

public interface IMcpTransport
{
    Task<IMcpSession> OpenAsync(McpServerConfig config, CancellationToken ct);
}

public interface IMcpSession : IAsyncDisposable
{
    McpDiscovery Discovery { get; }
    Task<McpOperationResult> CallToolAsync(string name, JsonElement args, CancellationToken ct);
    Task<McpOperationResult> ReadResourceAsync(string uri, CancellationToken ct);
    Task<McpOperationResult> GetPromptAsync(string name, JsonElement args, CancellationToken ct);
}
