using System.Net;
using System.Text;
using Endpoint.Api.Organization;
using Endpoint.Api.Rest;
using Microsoft.Extensions.Logging.Abstractions;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;

namespace Endpoint.Api.Mcp;

/// <summary> Opens official MCP SDK sessions over the same guarded outbound policy as Endpoint REST. </summary>
public sealed class McpTransportService(IOutboundPolicy policy) : IMcpTransport
{
    private static readonly HashSet<string> ForbiddenHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Host", "Connection", "Proxy-Connection", "Proxy-Authorization", "Transfer-Encoding", "Content-Length",
        "Content-Type", "Accept", "Upgrade", "TE", "Trailer", "Keep-Alive", "Expect", "Accept-Encoding",
        "Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "Origin",
        "X-Http-Method-Override", "X-Original-Url", "X-Rewrite-Url",
        "Mcp-Session-Id", "Mcp-Protocol-Version", "Mcp-Method", "Mcp-Name", "Last-Event-ID"
    };

    public async Task<IMcpSession> OpenAsync(McpServerConfig config, CancellationToken ct)
    {
        Uri endpoint;
        try { endpoint = policy.ValidateUri(config.Url); }
        catch (RestValidationException) { throw new McpTransportException("Enter a valid, permitted MCP HTTP or HTTPS endpoint."); }
        catch (DestinationRejectedException) { throw new McpTransportException("The MCP destination is blocked by the outbound policy."); }

        var headers = ValidateHeaders(config.Headers);
        var sockets = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseProxy = false,
            UseCookies = false,
            AutomaticDecompression = DecompressionMethods.None,
            ConnectTimeout = TimeSpan.FromSeconds(5),
            ConnectCallback = policy.ConnectAsync,
            PooledConnectionLifetime = TimeSpan.Zero,
            MaxConnectionsPerServer = 2,
            MaxResponseHeadersLength = 32
        };
        using var connectDeadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        connectDeadline.CancelAfter(TimeSpan.FromSeconds(20));
        var http = new HttpClient(new McpHttpGuard(endpoint, sockets))
        {
            Timeout = TimeSpan.FromSeconds(20),
            DefaultRequestVersion = HttpVersion.Version11,
            DefaultVersionPolicy = HttpVersionPolicy.RequestVersionExact,
            MaxResponseContentBufferSize = 512 * 1024
        };
        HttpClientTransport? transport = null;
        McpClient? client = null;
        try
        {
            transport = new HttpClientTransport(new HttpClientTransportOptions
            {
                Endpoint = endpoint,
                TransportMode = HttpTransportMode.StreamableHttp,
                AdditionalHeaders = headers,
                EnableStandaloneGetStream = false,
                MaxReconnectionAttempts = 0,
                ConnectionTimeout = TimeSpan.FromSeconds(5),
                Name = "Endpoint MCP"
            }, http, NullLoggerFactory.Instance, ownsHttpClient: false);
            client = await McpClient.CreateAsync(transport, new McpClientOptions
            {
                ClientInfo = new Implementation { Name = "Endpoint", Version = AppVersion.Current },
                InitializationTimeout = TimeSpan.FromSeconds(10),
                DiscoverProbeTimeout = TimeSpan.FromSeconds(2)
                // No roots, sampling, elicitation, authorization discovery, or server-side callbacks are configured.
            }, NullLoggerFactory.Instance, connectDeadline.Token);
            var discovery = await McpDiscoveryReader.ReadAsync(client, connectDeadline.Token);
            return new SdkMcpSession(client, transport, http, discovery);
        }
        catch (OperationCanceledException)
        {
            await CloseFailedConnectionAsync(client, transport, http);
            throw;
        }
        catch (Exception ex)
        {
            await CloseFailedConnectionAsync(client, transport, http);
            connectDeadline.Token.ThrowIfCancellationRequested();
            throw McpFailures.Safe(ex);
        }
    }

    private static Dictionary<string, string> ValidateHeaders(WorkspaceKeyValue[]? entries)
    {
        if (entries is null || entries.Length > 50)
            throw new McpTransportException("At most 50 custom MCP headers are supported.");
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        int size = 0;
        foreach (var entry in entries)
        {
            if (entry is null) throw new McpTransportException("Invalid MCP header.");
            if (!entry.Enabled) continue;
            var key = entry.Key;
            var value = entry.Value ?? "";
            if (string.IsNullOrWhiteSpace(key) || key.Length > 128 ||
                key.Any(c => !char.IsAsciiLetterOrDigit(c) && !"!#$%&'*+-.^_`|~".Contains(c)) ||
                ForbiddenHeaders.Contains(key) || key.StartsWith("Proxy-", StringComparison.OrdinalIgnoreCase) ||
                key.StartsWith("Sec-", StringComparison.OrdinalIgnoreCase) ||
                key.StartsWith("Content-", StringComparison.OrdinalIgnoreCase) ||
                key.StartsWith("Mcp-", StringComparison.OrdinalIgnoreCase) ||
                value.Any(c => c is '\r' or '\n' or '\0') || value.Length > 4096 ||
                !headers.TryAdd(key, value))
                throw new McpTransportException("MCP header is invalid, duplicated or reserved for the transport.");
            size += Encoding.UTF8.GetByteCount(key) + Encoding.UTF8.GetByteCount(value);
            if (size > 16 * 1024) throw new McpTransportException("MCP header values exceed 16 KiB.");
        }
        return headers;
    }

    private static async Task CloseFailedConnectionAsync(McpClient? client, HttpClientTransport? transport, HttpClient http)
    {
        // Cancel pending HTTP traffic immediately, even if the SDK cannot complete a graceful session close.
        http.Dispose();
        try
        {
            if (client is not null) await client.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2));
            else if (transport is not null) await transport.DisposeAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(2));
        }
        catch { /* No untrusted error text is returned or logged. */ }
    }
}

internal static class McpFailures
{
    public static McpTransportException Safe(Exception error)
    {
        for (Exception? current = error; current is not null; current = current.InnerException)
        {
            if (current is McpTransportException transport) return transport;
            if (current is DestinationRejectedException or RestValidationException)
                return new McpTransportException("The MCP destination is blocked by the outbound policy.");
            if (current is HttpRequestException { StatusCode: HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden })
                return new McpTransportException("The MCP server rejected authentication.");
        }
        return new McpTransportException("The MCP server could not complete the operation. Check its endpoint, credentials and protocol support.");
    }
}
