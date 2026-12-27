using System.Text;
using System.Text.Json;
using ModelContextProtocol;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;

namespace Endpoint.Api.Mcp;

/// <summary> Reads only advertised capability lists, with explicit pagination and size limits. </summary>
internal static class McpDiscoveryReader
{
    private const int MaxItems = 100;
    private const int MaxPages = 5;
    private const int MaxMetadataBytes = 256 * 1024;
    private const int MaxSchemaBytes = 32 * 1024;
    private static readonly JsonSerializerOptions WebOptions = new(JsonSerializerDefaults.Web);

    public static async Task<McpDiscovery> ReadAsync(McpClient client, CancellationToken ct)
    {
        var tools = new List<McpToolInfo>();
        var resources = new List<McpResourceInfo>();
        var prompts = new List<McpPromptInfo>();
        var budget = new DiscoveryBudget();
        var capabilities = JsonSerializer.SerializeToElement(client.ServerCapabilities, McpJsonUtilities.DefaultOptions);
        if (Encoding.UTF8.GetByteCount(capabilities.GetRawText()) > MaxSchemaBytes)
        {
            budget.Truncated = true;
            capabilities = JsonSerializer.SerializeToElement(new
            {
                tools = client.ServerCapabilities.Tools is not null,
                resources = client.ServerCapabilities.Resources is not null,
                prompts = client.ServerCapabilities.Prompts is not null
            });
        }

        if (client.ServerCapabilities.Tools is not null)
        {
            await ReadPagesAsync(
                async (cursor, token) =>
                {
                    var page = await client.ListToolsAsync(new ListToolsRequestParams { Cursor = cursor }, token);
                    return (page.Tools, page.NextCursor);
                },
                item =>
                {
                    if (!ValidIdentifier(item.Name) ||
                        Encoding.UTF8.GetByteCount(item.InputSchema.GetRawText()) > MaxSchemaBytes)
                    {
                        budget.Truncated = true;
                        return;
                    }
                    var tool = new McpToolInfo(item.Name, Shorten(item.Description, 2048, budget), item.InputSchema.Clone());
                    if (budget.TryInclude(tool)) tools.Add(tool);
                }, budget, ct);
        }

        if (client.ServerCapabilities.Resources is not null)
        {
            await ReadPagesAsync(
                async (cursor, token) =>
                {
                    var page = await client.ListResourcesAsync(new ListResourcesRequestParams { Cursor = cursor }, token);
                    return (page.Resources, page.NextCursor);
                },
                item =>
                {
                    if (!ValidIdentifier(item.Name) || string.IsNullOrWhiteSpace(item.Uri) || item.Uri.Length > 4096)
                    {
                        budget.Truncated = true;
                        return;
                    }
                    var resource = new McpResourceInfo(item.Uri, item.Name,
                        Shorten(item.Description, 2048, budget), Shorten(item.MimeType, 256, budget));
                    if (budget.TryInclude(resource)) resources.Add(resource);
                }, budget, ct);
        }

        if (client.ServerCapabilities.Prompts is not null)
        {
            await ReadPagesAsync(
                async (cursor, token) =>
                {
                    var page = await client.ListPromptsAsync(new ListPromptsRequestParams { Cursor = cursor }, token);
                    return (page.Prompts, page.NextCursor);
                },
                item =>
                {
                    if (!ValidIdentifier(item.Name))
                    {
                        budget.Truncated = true;
                        return;
                    }
                    var arguments = item.Arguments ?? [];
                    if (arguments.Count > 50 || arguments.Any(argument => !ValidIdentifier(argument.Name)))
                    {
                        budget.Truncated = true;
                        return;
                    }
                    var prompt = new McpPromptInfo(item.Name, Shorten(item.Description, 2048, budget),
                        arguments.Select(arg => new McpPromptArgument(arg.Name,
                            Shorten(arg.Description, 512, budget), arg.Required == true)).ToArray());
                    if (budget.TryInclude(prompt)) prompts.Add(prompt);
                }, budget, ct);
        }

        return new McpDiscovery(Shorten(client.ServerInfo?.Name, 256, budget) ?? "MCP server",
            Shorten(client.ServerInfo?.Version, 128, budget) ?? "", client.NegotiatedProtocolVersion,
            capabilities, tools.DistinctBy(x => x.Name, StringComparer.Ordinal).ToArray(),
            resources.DistinctBy(x => x.Uri, StringComparer.Ordinal).ToArray(),
            prompts.DistinctBy(x => x.Name, StringComparer.Ordinal).ToArray(), budget.Truncated);
    }

    private static async Task ReadPagesAsync<T>(
        Func<string?, CancellationToken, Task<(IList<T> Items, string? NextCursor)>> readPage,
        Action<T> include, DiscoveryBudget budget, CancellationToken ct)
    {
        string? cursor = null;
        int seen = 0;
        var visited = new HashSet<string>(StringComparer.Ordinal);
        for (int page = 0; page < MaxPages; page++)
        {
            var result = await readPage(cursor, ct);
            foreach (var item in result.Items)
            {
                if (++seen > MaxItems)
                {
                    budget.Truncated = true;
                    return;
                }
                include(item);
            }
            cursor = result.NextCursor;
            if (string.IsNullOrEmpty(cursor)) return;
            if (cursor.Length > 4096 || !visited.Add(cursor) || seen >= MaxItems)
            {
                budget.Truncated = true;
                return;
            }
        }
        budget.Truncated = true;
    }

    private static bool ValidIdentifier(string? value)
        => !string.IsNullOrWhiteSpace(value) && value.Length <= 256 && !value.Any(char.IsControl);

    private static string? Shorten(string? text, int maximum, DiscoveryBudget budget)
    {
        if (text is null || text.Length <= maximum) return text;
        budget.Truncated = true;
        return text[..maximum];
    }

    private sealed class DiscoveryBudget
    {
        private int remaining = MaxMetadataBytes;
        public bool Truncated { get; set; }
        public bool TryInclude<T>(T item)
        {
            int bytes = JsonSerializer.SerializeToUtf8Bytes(item, WebOptions).Length;
            if (bytes > remaining)
            {
                Truncated = true;
                return false;
            }
            remaining -= bytes;
            return true;
        }
    }
}
