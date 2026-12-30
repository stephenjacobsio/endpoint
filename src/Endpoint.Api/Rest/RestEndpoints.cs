using System.Threading.RateLimiting;
using Endpoint.Api.Organization;
using Endpoint.Api.Demo;

namespace Endpoint.Api.Rest;

public static class RestEndpoints
{
    public static IServiceCollection AddRestWorkspace(this IServiceCollection services, bool publicDemo = false)
    {
        services.AddSingleton<IOutboundPolicy, OutboundPolicy>();
        services.AddSingleton<RestExecutor>();
        services.AddSingleton<IRestExecutor>(sp => publicDemo
            ? new DemoRestExecutor(sp.GetRequiredService<RestExecutor>()) : sp.GetRequiredService<RestExecutor>());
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
        var rest = app.MapGroup("/api/rest").RequireAuthorization().AddEndpointFilter<WorkspaceScopeFilter>();
        rest.MapPost("/execute", async (HttpContext context, RestRequest request, IRestExecutor executor, IRequestHistory history, CancellationToken ct) =>
        {
            try
            {
                var response = await executor.ExecuteAsync(request, ct);
                if (!await history.RecordAsync(WorkspaceScopeFilter.GetScope(context), request, response))
                    response = response with { HistoryWarning = "Response received, but request history could not be saved." };
                return Results.Ok(response);
            }
            catch (RestValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        }).RequireRateLimiting("rest-send");

        rest.MapPost("/runs", async (HttpContext context, RunRequest request, RequestRunner runner,
            AccountWorkspaceStore workspaces, CancellationToken ct) =>
        {
            try
            {
                var workspace = WorkspaceScopeFilter.GetScope(context);
                var run = runner.Start(workspace, request);
                // The workspace may have been deleted in another session while the run started.
                if (!await workspaces.ExistsAsync(workspace, ct))
                {
                    runner.CancelWorkspace(workspace);
                    return Results.NotFound(new { error = "Workspace not found." });
                }
                return Results.Ok(run);
            }
            catch (RestValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        }).RequireRateLimiting("rest-run");

        rest.MapGet("/runs/{id}", (HttpContext context, string id, RequestRunner runner) =>
            runner.Get(WorkspaceScopeFilter.GetScope(context), id) is { } run ? Results.Ok(run) : Results.NotFound(new { error = "Run not found or expired." }));
        rest.MapDelete("/runs/{id}", (HttpContext context, string id, RequestRunner runner) =>
            runner.Cancel(WorkspaceScopeFilter.GetScope(context), id) is { } run ? Results.Ok(run) : Results.NotFound(new { error = "Run not found or expired." }));
    }
}
