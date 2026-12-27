using System.Net;

namespace Endpoint.Api.Mcp;

/// <summary> confines SDK HTTP traffic to the configured endpoint and caps raw JSON and SSE response bytes. </summary>
internal sealed class McpHttpGuard(Uri endpoint, HttpMessageHandler inner) : DelegatingHandler(inner)
{
    private const int MaxResponseBytes = 512 * 1024;
    private const int MaxRequestBytes = 128 * 1024;
    private static readonly TimeSpan ResponseDeadline = TimeSpan.FromSeconds(20);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        // No redirects, remote discovery URLs or alternate origins are followed by this client.
        if (request.RequestUri != endpoint || request.Method != HttpMethod.Post && request.Method != HttpMethod.Delete)
            throw new McpTransportException("MCP requests must remain on the configured Streamable HTTP endpoint.");
        request.Version = HttpVersion.Version11;
        request.VersionPolicy = HttpVersionPolicy.RequestVersionExact;
        if (request.Content?.Headers.ContentLength > MaxRequestBytes)
            throw new McpTransportException("MCP request exceeds the 128 KiB limit.");

        var response = await base.SendAsync(request, ct);
        try
        {
            if ((int)response.StatusCode is >= 300 and < 400)
                throw new McpTransportException("MCP redirects are disabled.");
            if (response.Content.Headers.ContentLength > MaxResponseBytes)
                throw new McpTransportException("MCP response exceeds the 512 KiB limit.");
            response.Content = new BoundedMcpContent(response.Content, MaxResponseBytes, ResponseDeadline);
            return response;
        }
        catch
        {
            response.Dispose();
            throw;
        }
    }
}

/// <summary> Keeps streaming semantics: each read is bounded, including server-sent events. </summary>
internal sealed class BoundedMcpContent : HttpContent
{
    private readonly HttpContent inner;
    private readonly int maxBytes;
    private readonly CancellationTokenSource deadline;
    private int disposed;

    public BoundedMcpContent(HttpContent inner, int maxBytes, TimeSpan timeout)
    {
        this.inner = inner;
        this.maxBytes = maxBytes;
        deadline = new CancellationTokenSource(timeout);
        foreach (var header in inner.Headers)
            Headers.TryAddWithoutValidation(header.Key, header.Value);
    }

    protected override bool TryComputeLength(out long length)
    {
        length = inner.Headers.ContentLength ?? 0;
        return inner.Headers.ContentLength.HasValue;
    }

    protected override async Task<Stream> CreateContentReadStreamAsync()
        => await CreateContentReadStreamAsync(CancellationToken.None);

    protected override async Task<Stream> CreateContentReadStreamAsync(CancellationToken ct)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct, deadline.Token);
        var stream = await inner.ReadAsStreamAsync(linked.Token);
        return new BoundedMcpReadStream(stream, maxBytes, deadline.Token);
    }

    protected override Stream CreateContentReadStream(CancellationToken ct)
        => CreateContentReadStreamAsync(ct).GetAwaiter().GetResult();

    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context)
        => SerializeToStreamAsync(stream, context, CancellationToken.None);

    protected override async Task SerializeToStreamAsync(Stream stream, TransportContext? context, CancellationToken ct)
    {
        await using var bounded = await CreateContentReadStreamAsync(ct);
        await bounded.CopyToAsync(stream, ct);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && Interlocked.Exchange(ref disposed, 1) == 0)
        {
            deadline.Cancel();
            inner.Dispose();
            deadline.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class BoundedMcpReadStream(Stream inner, int maximum, CancellationToken deadline) : Stream
{
    private int bytesRead;
    public override bool CanRead => inner.CanRead;
    public override bool CanSeek => false;
    public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct, deadline);
        // Read at most one extra byte to distinguish exact-limit responses from oversized streams.
        var count = Math.Min(buffer.Length, maximum - bytesRead + 1);
        var read = await inner.ReadAsync(buffer[..count], linked.Token);
        bytesRead += read;
        if (bytesRead > maximum)
            throw new McpTransportException("MCP response exceeds the 512 KiB limit.");
        return read;
    }

    public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct)
        => ReadAsync(buffer.AsMemory(offset, count), ct).AsTask();

    public override int Read(byte[] buffer, int offset, int count)
        => ReadAsync(buffer.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();

    public override void Flush() => throw new NotSupportedException();
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    protected override void Dispose(bool disposing) { if (disposing) inner.Dispose(); base.Dispose(disposing); }
}
