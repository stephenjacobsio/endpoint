using Endpoint.Api.Demo;

namespace Endpoint.Api.Auth;

public static class SameOriginGuard
{
    public static async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        if (request.Path.StartsWithSegments("/api") &&
            !HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method) &&
            !HttpMethods.IsOptions(request.Method))
        {
            var origin = request.Headers.Origin.ToString();
            var publicDemo = context.RequestServices.GetRequiredService<DeploymentMode>().PublicDemo;
            var expectedScheme = publicDemo ? "https" : request.Scheme;
            var sameOrigin = string.IsNullOrEmpty(origin) ||
                (Uri.TryCreate(origin, UriKind.Absolute, out var uri) &&
                 uri.Scheme.Equals(expectedScheme, StringComparison.OrdinalIgnoreCase) &&
                 uri.Authority.Equals(request.Host.Value, StringComparison.OrdinalIgnoreCase));
            if (request.Headers["X-Endpoint-CSRF"] != "1" || !sameOrigin ||
                request.Headers["Sec-Fetch-Site"] == "cross-site" ||
                !request.HasJsonContentType())
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(new { error = "Only same-origin JSON requests are accepted." });
                return;
            }
        }
        await next(context);
    }
}
