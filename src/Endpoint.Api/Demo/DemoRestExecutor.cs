using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Endpoint.Api.Rest;

namespace Endpoint.Api.Demo;

/// <summary>Public demo sends real requests to explicitly permitted public APIs.</summary>
public sealed partial class DemoRestExecutor(RestExecutor executor) : IRestExecutor, IDisposable
{
    public const string Host = "jsonplaceholder.typicode.com";
    public const string BaseUrl = "https://" + Host;

    private readonly FixedWindowRateLimiter rateLimit = new(new FixedWindowRateLimiterOptions
    {
        PermitLimit = 60,
        Window = TimeSpan.FromMinutes(1),
        QueueLimit = 0,
        AutoReplenishment = true
    });
    private readonly FixedWindowRateLimiter graphRateLimit = new(new FixedWindowRateLimiterOptions
    {
        PermitLimit = 8, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true
    });
    private static readonly HashSet<string> AllowedHeaders = new(
        ["Accept", "Content-Type", "Accept-Language", "Cache-Control"], StringComparer.OrdinalIgnoreCase);

    [GeneratedRegex(@"^/(?:posts|users|comments)(?:/[1-9][0-9]{0,8})?/?$|^/posts/[1-9][0-9]{0,8}/comments/?$|^/users/[1-9][0-9]{0,8}/posts/?$", RegexOptions.CultureInvariant)]
    private static partial Regex AllowedRoutes();

    public Uri Validate(RestRequest? request)
    {
        var uri = executor.Validate(request);
        if (DemoGraphQlPolicy.IsHost(uri.IdnHost))
        {
            DemoGraphQlPolicy.Validate(uri, request!);
            return uri;
        }
        if (uri.Scheme != "https" || !uri.IdnHost.Equals(Host, StringComparison.OrdinalIgnoreCase) ||
            uri.Port != 443 || !AllowedRoutes().IsMatch(uri.AbsolutePath))
            throw new RestValidationException("Public demo: use HTTPS JSONPlaceholder posts, users or comments routes. Self-host Endpoint to test other destinations.");
        if (request!.Headers?.Any(header => header.Enabled && !AllowedHeaders.Contains(header.Key!)) == true)
            throw new RestValidationException("Public demo accepts only Accept, Content-Type, Accept-Language and Cache-Control headers. Do not enter API credentials.");
        return uri;
    }

    public Uri ValidateForRun(RestRequest? request)
    {
        var uri = Validate(request);
        if (DemoGraphQlPolicy.IsHost(uri.IdnHost))
            throw new RestValidationException("The shared GraphQL demo supports single requests only. Self-host Endpoint for repeated traffic.");
        return uri;
    }

    public async Task<RestResponse> ExecuteAsync(RestRequest request, CancellationToken cancellationToken)
    {
        var uri = Validate(request);
        using var lease = (DemoGraphQlPolicy.IsHost(uri.IdnHost) ? graphRateLimit : rateLimit).AttemptAcquire(1);
        if (!lease.IsAcquired)
            return new RestResponse(429, "Public demo rate limit", 0, "", [], false,
                "The shared demo request limit has been reached. Wait a minute and try again.");

        // The regular executor checks public IP addresses at connection time,
        // uses no proxy or redirects, and bounds body size and timeout.
        return await executor.ExecuteAsync(request, cancellationToken);
    }

    public void Dispose() { rateLimit.Dispose(); graphRateLimit.Dispose(); }
}
