using System.Threading.RateLimiting;

namespace Endpoint.Api.Rest;

public static class RestEndpoints
{
    public static IServiceCollection AddRestWorkspace(this IServiceCollection services)
    {
        services.AddSingleton<IOutboundPolicy, OutboundPolicy>();
        services.AddSingleton<IRestExecutor, RestExecutor>();
        services.AddSingleton<RequestRunner>();
        services.AddHttpClient("endpoint-outbound", client => client.Timeout = Timeout.InfiniteTimeSpan)
            .ConfigurePrimaryHttpMessageHandler(sp =>
            {
                var policy = sp.GetRequiredService<IOutboundPolicy>();
                return new SocketsHttpHandler
                {
                    AllowAutoRedirect = false,
                    UseProxy = false,
                    UseCookies = false,
                    AutomaticDecompression = System.Net.DecompressionMethods.None,
                    ConnectTimeout = TimeSpan.FromSeconds(10),
                    ConnectCallback = policy.ConnectAsync,
                    PooledConnectionLifetime = TimeSpan.Zero, // Re-resolve and check each new execution.
                    MaxConnectionsPerServer = 2,
                    MaxResponseHeadersLength = 32
                };
            })
            .RemoveAllLoggers();
        return services;
    }

    public static void AddRestRateLimits(this Microsoft.AspNetCore.RateLimiting.RateLimiterOptions options)
    {
        options.AddPolicy("rest-send", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
        options.AddPolicy("rest-run", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 3,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    }

    public static void MapRestWorkspace(this WebApplication app)
    {
        var rest = app.MapGroup("/api/rest").RequireAuthorization();
        rest.MapPost("/execute", async (RestRequest request, IRestExecutor executor, CancellationToken ct) =>
        {
            try { return Results.Ok(await executor.ExecuteAsync(request, ct)); }
            catch (RestValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        }).RequireRateLimiting("rest-send");

        rest.MapPost("/runs", (RunRequest request, RequestRunner runner) =>
        {
            try { return Results.Ok(runner.Start(request)); }
            catch (RestValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        }).RequireRateLimiting("rest-run");

        rest.MapGet("/runs/{id}", (string id, RequestRunner runner) =>
            runner.Get(id) is { } run ? Results.Ok(run) : Results.NotFound(new { error = "Run not found or expired." }));
        rest.MapDelete("/runs/{id}", (string id, RequestRunner runner) =>
            runner.Cancel(id) is { } run ? Results.Ok(run) : Results.NotFound(new { error = "Run not found or expired." }));
    }
}
