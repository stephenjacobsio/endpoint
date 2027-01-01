using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace Endpoint.Api.Rest;

public interface IRestExecutor
{
    Uri Validate(RestRequest? request);
    Uri ValidateForRun(RestRequest? request) => Validate(request);
    Task<RestResponse> ExecuteAsync(RestRequest request, CancellationToken cancellationToken);
}

public sealed class RestExecutor(IOutboundPolicy policy, IHttpClientFactory clients) : IRestExecutor
{
    public const int MaxResponseBytes = 256 * 1024;
    private const int MaxBodyBytes = 64 * 1024;
    private readonly SemaphoreSlim slots = new(2, 2);
    private static readonly HashSet<string> Methods = new(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], StringComparer.Ordinal);
    private static readonly HashSet<string> ForbiddenHeaders = new([
        "Host", "Connection", "Proxy-Connection", "Proxy-Authorization", "Transfer-Encoding", "Content-Length",
        "Upgrade", "TE", "Trailer", "Keep-Alive", "Expect", "Accept-Encoding", "Forwarded", "X-Forwarded-For",
        "X-Forwarded-Host", "X-Forwarded-Proto"
    ], StringComparer.OrdinalIgnoreCase);

    public Uri Validate(RestRequest? request)
    {
        if (request is null || request.Method is null || !Methods.Contains(request.Method))
            throw new RestValidationException("Select a supported HTTP method.");
        if (request.TimeoutSeconds is < 1 or > 30)
            throw new RestValidationException("Timeout must be from 1 to 30 seconds.");
        if (request.Body is not null && Encoding.UTF8.GetByteCount(request.Body) > MaxBodyBytes)
            throw new RestValidationException("Request body exceeds the 64 KB limit.");
        if (request.Headers is { Length: > 50 })
            throw new RestValidationException("A request can contain at most 50 headers.");
        foreach (var header in request.Headers ?? [])
        {
            if (header is null) throw new RestValidationException("A request header cannot be null.");
            if (!header.Enabled) continue;
            if (string.IsNullOrWhiteSpace(header.Key) || header.Key.Length > 128 ||
                header.Key.Any(c => !char.IsAsciiLetterOrDigit(c) && !"!#$%&'*+-.^_`|~".Contains(c)) ||
                ForbiddenHeaders.Contains(header.Key) || (header.Value?.Length ?? 0) > 4096 ||
                (header.Value?.Any(c => c is '\r' or '\n' or '\0') ?? false))
                throw new RestValidationException("A request header is invalid or reserved by Endpoint.");
        }
        if (request.Body is null && request.Headers?.Any(h => h.Enabled && h.Key?.StartsWith("Content-", StringComparison.OrdinalIgnoreCase) == true) == true)
            throw new RestValidationException("Content headers require a request body.");
        try { return policy.ValidateUri(request.Url); }
        catch (DestinationRejectedException ex) { throw new RestValidationException(ex.Message); }
    }

    public async Task<RestResponse> ExecuteAsync(RestRequest request, CancellationToken cancellationToken)
    {
        var uri = Validate(request);
        var watch = Stopwatch.StartNew();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(request.TimeoutSeconds));
        var entered = false;
        try
        {
            await slots.WaitAsync(timeout.Token);
            entered = true;
            using var message = CreateHttpRequest(request, uri);
            using var client = clients.CreateClient("endpoint-outbound");
            using var response = await client.SendAsync(message, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            return await ReadResponseAsync(response, watch, timeout.Token);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        { throw; }
        catch (OperationCanceledException)
        { return Error(watch, "Request timed out."); }
        catch (RestValidationException ex)
        { return Error(watch, ex.Message); }
        catch (DestinationRejectedException ex)
        { return Error(watch, ex.Message); }
        catch (HttpRequestException ex) when (FindPolicyError(ex) is { } blocked)
        { return Error(watch, blocked.Message); }
        catch (HttpRequestException)
        { return Error(watch, "Connection or HTTP protocol error. Check the URL, network and TLS certificate."); }
        catch (IOException)
        { return Error(watch, "The response could not be read."); }
        finally { if (entered) slots.Release(); }
    }

    private static HttpRequestMessage CreateHttpRequest(RestRequest request, Uri uri)
    {
        var message = new HttpRequestMessage(new HttpMethod(request.Method!), uri)
        {
            Version = HttpVersion.Version11,
            VersionPolicy = HttpVersionPolicy.RequestVersionExact
        };
        try
        {
            if (request.Body is not null)
            {
                message.Content = new ByteArrayContent(Encoding.UTF8.GetBytes(request.Body));
                message.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
            }
            foreach (var header in request.Headers ?? [])
            {
                if (!header.Enabled) continue;
                ApplyHeader(message, header);
            }
            return message;
        }
        catch { message.Dispose(); throw; }
    }

    private static void ApplyHeader(HttpRequestMessage message, RequestHeader header)
    {
        var key = header.Key!;
        var value = header.Value ?? "";
        if (key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase))
        {
            if (!MediaTypeHeaderValue.TryParse(value, out var contentType))
                throw new RestValidationException("The Content-Type header is invalid.");
            message.Content!.Headers.ContentType = contentType;
            return;
        }
        if (!message.Headers.TryAddWithoutValidation(key, value) &&
            (message.Content is null || !message.Content.Headers.TryAddWithoutValidation(key, value)))
            throw new RestValidationException("A request header could not be applied.");
    }

    private static async Task<RestResponse> ReadResponseAsync(HttpResponseMessage response, Stopwatch watch, CancellationToken ct)
    {
        var headers = response.Headers.Concat(response.Content.Headers)
            .Select(h => new ResponseHeader(h.Key, IsSensitive(h.Key) ? "[redacted]" : string.Join(", ", h.Value)))
            .ToArray();
        var contentTypeValue = response.Content.Headers.ContentType?.MediaType ?? "";
        bool text = contentTypeValue.StartsWith("text/", StringComparison.OrdinalIgnoreCase) ||
                contentTypeValue.Contains("json", StringComparison.OrdinalIgnoreCase) ||
                contentTypeValue.Contains("xml", StringComparison.OrdinalIgnoreCase) ||
                contentTypeValue.Contains("javascript", StringComparison.OrdinalIgnoreCase) ||
                contentTypeValue.Length == 0;
        var buffer = new byte[MaxResponseBytes + 1];
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        int length = 0;
        while (length < buffer.Length)
        {
            int read = await stream.ReadAsync(buffer.AsMemory(length), ct);
            if (read == 0) break;
            length += read;
        }
        bool truncated = length > MaxResponseBytes;
        var body = text ? Encoding.UTF8.GetString(buffer, 0, Math.Min(length, MaxResponseBytes)) :
            $"[Binary response: {Math.Min(length, MaxResponseBytes)} bytes{(truncated ? " or more" : "")}; not displayed]";
        return new RestResponse((int)response.StatusCode, response.ReasonPhrase ?? response.StatusCode.ToString(),
            watch.Elapsed.TotalMilliseconds, body, headers, truncated);
    }

    private static bool IsSensitive(string name)
        => name.Contains("cookie", StringComparison.OrdinalIgnoreCase) ||
           name.Contains("authorization", StringComparison.OrdinalIgnoreCase) ||
           name.Contains("token", StringComparison.OrdinalIgnoreCase) ||
           name.Contains("secret", StringComparison.OrdinalIgnoreCase) ||
           name.Contains("api-key", StringComparison.OrdinalIgnoreCase) ||
           name.Contains("apikey", StringComparison.OrdinalIgnoreCase);

    private static DestinationRejectedException? FindPolicyError(Exception exception)
        => exception as DestinationRejectedException ?? (exception.InnerException is { } inner ? FindPolicyError(inner) : null);
    private static RestResponse Error(Stopwatch watch, string error)
        => new(0, "Network error", watch.Elapsed.TotalMilliseconds, "", [], false, error);
}
