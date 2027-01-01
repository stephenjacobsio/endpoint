using System.Net;
using System.Net.Sockets;
using Endpoint.Api.Demo;

namespace Endpoint.Api.Rest;

// DNS answers are checked at the point of connection, and the exact checked IP is used.
// No proxy, HTTP/3, redirects or implicit credential forwarding are allowed.
public interface IOutboundPolicy
{
    Uri ValidateUri(string? value);
    ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct);
}

public sealed class OutboundPolicy(IConfiguration configuration) : IOutboundPolicy
{
    private readonly bool publicDemo = configuration.GetValue<bool>("Endpoint:PublicDemo");
    private readonly HashSet<string> allowedPrivate = (configuration.GetValue<bool>("Endpoint:PublicDemo")
            ? "" : configuration["Endpoint:AllowedPrivateDestinations"] ?? "")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Select(value => value.ToLowerInvariant()).ToHashSet(StringComparer.OrdinalIgnoreCase);

    public Uri ValidateUri(string? value)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Length > 4096 ||
            !Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(uri.UserInfo) ||
            !string.IsNullOrEmpty(uri.Fragment) || string.IsNullOrWhiteSpace(uri.Host) ||
            uri.Port is < 1 or > 65535)
            throw new RestValidationException("Enter an absolute HTTP or HTTPS URL without credentials or a fragment.");

        var host = NormalizeHost(uri.IdnHost);
        if (publicDemo && (uri.Scheme != "https" || uri.Port != 443 ||
            !IsDemoHost(uri.IdnHost)))
            throw new RestValidationException("Public demo allows only HTTPS JSONPlaceholder and Countries GraphQL.");
        if (IsMetadataHostname(host))
            throw new RestValidationException("Metadata destinations are always blocked.");
        if (IPAddress.TryParse(host, out var ip))
            EnsureAllowed(ip, host, uri.Port);
        return uri;
    }

    public async ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        var host = NormalizeHost(context.DnsEndPoint.Host);
        var port = context.DnsEndPoint.Port;
        if (publicDemo && (!IsDemoHost(host) || port != 443))
            throw new DestinationRejectedException("Public demo allows only HTTPS JSONPlaceholder and Countries GraphQL.");
        if (IsMetadataHostname(host))
            throw new DestinationRejectedException("Metadata destinations are always blocked.");

        IPAddress[] addresses = IPAddress.TryParse(host, out var literal)
            ? [literal] : await Dns.GetHostAddressesAsync(host, ct);
        if (addresses.Length == 0 || addresses.Length > 32)
            throw new DestinationRejectedException("The destination did not resolve to a usable address.");

        // Reject the entire result when DNS returns any prohibited address.
        foreach (var address in addresses) EnsureAllowed(address, host, port);

        foreach (var address in addresses)
        {
            ct.ThrowIfCancellationRequested();
            var socket = new Socket(address.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(new IPEndPoint(address, port), ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch (SocketException) { socket.Dispose(); }
            catch { socket.Dispose(); throw; }
        }
        throw new HttpRequestException("Unable to connect to the destination.");
    }

    internal void EnsureAllowed(IPAddress address, string host, int port)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var category = Classify(address);
        if (category == AddressCategory.Blocked)
            throw new DestinationRejectedException("Reserved, link-local and metadata destinations are always blocked.");
        if (category == AddressCategory.Private)
        {
            var authority = host.Contains(':') ? $"[{host}]:{port}" : $"{host}:{port}";
            if (!allowedPrivate.Contains(authority))
                throw new DestinationRejectedException("Private destinations require an exact host:port allowlist entry.");
        }
    }

    private static bool IsDemoHost(string host) => host.Equals(DemoRestExecutor.Host, StringComparison.OrdinalIgnoreCase) || DemoGraphQlPolicy.IsHost(host);
    private static string NormalizeHost(string host) => host.Trim('[', ']').TrimEnd('.').ToLowerInvariant();
    private static bool IsMetadataHostname(string host)
        => host is "metadata" or "metadata.google.internal" or "instance-data" or "instance-data.ec2.internal" ||
           host.EndsWith(".metadata.google.internal", StringComparison.Ordinal);

    internal static AddressCategory Classify(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var b = address.GetAddressBytes();
        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            if (b[0] == 0 || b[0] >= 224 || b[0] == 169 && b[1] == 254 ||
                b[0] == 192 && b[1] == 0 && b[2] is 0 or 2 ||
                b[0] == 192 && b[1] == 88 && b[2] == 99 ||
                b[0] == 198 && (b[1] is 18 or 19 || b[1] == 51 && b[2] == 100) ||
                b[0] == 203 && b[1] == 0 && b[2] == 113 ||
                address.Equals(IPAddress.Parse("168.63.129.16")) ||
                address.Equals(IPAddress.Parse("100.100.100.200")))
                return AddressCategory.Blocked;
            if (b[0] is 10 or 127 || b[0] == 172 && b[1] is >= 16 and <= 31 ||
                b[0] == 192 && b[1] == 168 || b[0] == 100 && b[1] is >= 64 and <= 127)
                return AddressCategory.Private;
            return AddressCategory.Public;
        }

        if (address.Equals(IPAddress.IPv6Loopback)) return AddressCategory.Private;
        if (address.IsIPv6LinkLocal || address.IsIPv6Multicast || address.IsIPv6SiteLocal ||
            address.Equals(IPAddress.IPv6Any) || b[0] == 0xfd && b[1] == 0 && b[2] == 0xec && b[3] == 0x02)
            return AddressCategory.Blocked;
        if ((b[0] & 0xfe) == 0xfc) return AddressCategory.Private;
        // Only global unicast, excluding transition routes and documentation ranges.
        if ((b[0] & 0xe0) != 0x20 || b[0] == 0x20 && b[1] == 0x02 ||
            b[0] == 0x20 && b[1] == 0x01 && ((b[2] == 0x0d && b[3] == 0xb8) || b[2] == 0))
            return AddressCategory.Blocked;
        return AddressCategory.Public;
    }

    internal enum AddressCategory { Public, Private, Blocked }
}
