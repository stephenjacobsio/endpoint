using System.Text.Json;
using System.Threading.RateLimiting;
using Endpoint.Api.Organization;
using Endpoint.Api.Demo;

namespace Endpoint.Api.Mcp;

public static class McpEndpoints
{
    public static IServiceCollection AddMcpWorkspace(this IServiceCollection services, bool publicDemo = false)
    {
        services.AddScoped<McpServerStore>();
        services.AddSingleton<IMcpProtocolLogStore, McpProtocolLogStore>();
        if (publicDemo) services.AddSingleton<IMcpTransport, DemoMcpTransport>();
        else services.AddSingleton<IMcpTransport, McpTransportService>();
        services.AddSingleton<McpConnectionRegistry>();
        services.AddHostedService(sp => sp.GetRequiredService<McpConnectionRegistry>());
        return services;
    }

    public static void AddMcpRateLimits(this Microsoft.AspNetCore.RateLimiting.RateLimiterOptions options)
    {
        options.AddPolicy("mcp-connect", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 8, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
        options.AddPolicy("mcp-operation", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    }

    public static void MapMcpWorkspace(this WebApplication app)
    {
        var mcp = app.MapGroup("/api/mcp").RequireAuthorization().AddEndpointFilter<WorkspaceScopeFilter>();
        mcp.MapGet("/servers", async (HttpContext context, McpServerStore store, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(await store.GetAsync(WorkspaceScopeFilter.GetScope(context), ct));
        });
        mcp.MapPut("/servers", async (HttpContext context, McpServerSnapshot input, McpServerStore store, McpConnectionRegistry registry, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            try
            {
                var owner = WorkspaceScopeFilter.GetScope(context);
                var saved = await store.SaveAsync(owner, input, ct);
                await registry.InvalidateChangedAsync(owner, saved.Servers, CancellationToken.None);
                return Results.Ok(saved);
            }
            catch (McpConfigException ex) { return Results.BadRequest(new { error = ex.Message }); }
            catch (McpConflictException) { return Results.Conflict(new { error = "MCP servers changed in another tab. Reload the saved configurations before saving." }); }
        });
        mcp.MapPost("/connect", async (HttpContext context, ConnectRequest input, McpServerStore store, McpConnectionRegistry registry, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (app.Services.GetRequiredService<DeploymentMode>().PublicDemo) return PublicDemoDisabled();
            var owner = WorkspaceScopeFilter.GetScope(context);
            var config = (await store.GetAsync(owner, ct)).Servers.SingleOrDefault(server => server.Id == input.ServerId);
            if (config is null) return Results.NotFound(new { error = "Save an MCP server configuration before connecting." });
            try
            {
                var connected = await registry.ConnectAsync(owner, config, ct);
                var discovery = connected.Discovery;
                return Results.Ok(new
                {
                    connectionId = connected.Id,
                    discovery.ServerName, discovery.ServerVersion, discovery.ProtocolVersion, discovery.Capabilities,
                    discovery.Tools, discovery.Resources, discovery.Prompts, discovery.Truncated
                });
            }
            catch (McpConnectionException ex) { return Error(ex); }
        }).RequireRateLimiting("mcp-connect");
        mcp.MapPost("/connections/{id}/tools/call", async (HttpContext context, string id, ToolCallRequest input, McpConnectionRegistry registry, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (app.Services.GetRequiredService<DeploymentMode>().PublicDemo) return PublicDemoDisabled();
            try { return Results.Ok(await registry.CallToolAsync(WorkspaceScopeFilter.GetScope(context), id, input.Name, input.Arguments, input.Confirmed, ct)); }
            catch (McpConnectionException ex) { return Error(ex); }
        }).RequireRateLimiting("mcp-operation");
        mcp.MapPost("/connections/{id}/resources/read", async (HttpContext context, string id, ResourceReadRequest input, McpConnectionRegistry registry, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (app.Services.GetRequiredService<DeploymentMode>().PublicDemo) return PublicDemoDisabled();
            try { return Results.Ok(await registry.ReadResourceAsync(WorkspaceScopeFilter.GetScope(context), id, input.Uri, ct)); }
            catch (McpConnectionException ex) { return Error(ex); }
        }).RequireRateLimiting("mcp-operation");
        mcp.MapPost("/connections/{id}/prompts/get", async (HttpContext context, string id, PromptGetRequest input, McpConnectionRegistry registry, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            if (app.Services.GetRequiredService<DeploymentMode>().PublicDemo) return PublicDemoDisabled();
            try { return Results.Ok(await registry.GetPromptAsync(WorkspaceScopeFilter.GetScope(context), id, input.Name, input.Arguments, ct)); }
            catch (McpConnectionException ex) { return Error(ex); }
        }).RequireRateLimiting("mcp-operation");
        mcp.MapDelete("/connections/{id}", async (HttpContext context, string id, McpConnectionRegistry registry, CancellationToken ct) =>
            await registry.DisconnectAsync(WorkspaceScopeFilter.GetScope(context), id, ct)
                ? Results.Ok(new { disconnected = true }) : Results.NotFound(new { error = "Connection not found." }));
        mcp.MapGet("/connections/{id}/logs", async (HttpContext context, string id, IMcpProtocolLogStore logs, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { entries = await logs.ListAsync(WorkspaceScopeFilter.GetScope(context), id, ct) });
        });
    }

    private static IResult PublicDemoDisabled() => Results.Json(new { error = DemoMcpTransport.ConnectionDisabled }, statusCode: 403);
    private static IResult Error(McpConnectionException ex) => Results.Json(new { error = ex.Message }, statusCode: ex.StatusCode);
    public sealed record ConnectRequest(string? ServerId);
    public sealed record ToolCallRequest(string? Name, JsonElement Arguments, bool Confirmed);
    public sealed record ResourceReadRequest(string? Uri);
    public sealed record PromptGetRequest(string? Name, JsonElement Arguments);
}
