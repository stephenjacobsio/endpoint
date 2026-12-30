using System.Text.Json;
using Endpoint.Api.Mcp;

namespace Endpoint.Api.Demo;

// One local, read-only fixture. Never creates a network connection or SDK
// transport in public demo mode.
public sealed class DemoMcpTransport : IMcpTransport
{
    public Task<IMcpSession> OpenAsync(McpServerConfig config, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!Uri.TryCreate(config.Url, UriKind.Absolute, out var uri) ||
            uri.AbsoluteUri != "https://api.example.test/mcp")
            throw new McpTransportException("Public demo: connect to https://api.example.test/mcp. Self-host Endpoint for real MCP servers.");
        return Task.FromResult<IMcpSession>(new FixtureSession());
    }

    private sealed class FixtureSession : IMcpSession
    {
        public McpDiscovery Discovery { get; } = new("Coffee API (simulated)", "1.0.0", "2025-11-25",
            JsonSerializer.SerializeToElement(new { tools = new { }, resources = new { }, prompts = new { } }),
            [new("list_shops", "List sample coffee shops; no external call is made.",
                JsonSerializer.SerializeToElement(new { type = "object", properties = new { } }))],
            [new("demo://coffee/guide", "Demo guide", "Local example resource", "text/plain")],
            [new("hello", "Example prompt", [])]);

        public Task<McpOperationResult> CallToolAsync(string name, JsonElement args, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(Result("CafeLatte (Valencia), The Daily Grind (Stevenson Ranch) — simulated result."));
        }

        public Task<McpOperationResult> ReadResourceAsync(string uri, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(Result("This local MCP fixture illustrates resource reading."));
        }

        public Task<McpOperationResult> GetPromptAsync(string name, JsonElement args, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            return Task.FromResult(Result("Describe the sample coffee shops."));
        }

        private static McpOperationResult Result(string text) =>
            new(new[] { new { type = "text", text } }, false, false);

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
