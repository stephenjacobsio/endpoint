using System.Security.Claims;

namespace Endpoint.Api.Organization;

public static class OrganizationEndpoints
{
    public static IServiceCollection AddOrganization(this IServiceCollection services)
    {
        services.AddScoped<WorkspaceStore>();
        services.AddScoped<AccountWorkspaceStore>();
        services.AddSingleton<HistoryStore>();
        services.AddSingleton<IRequestHistory>(sp => sp.GetRequiredService<HistoryStore>());
        services.AddSingleton<WorkspaceInterchange>();
        return services;
    }

    public static void MapOrganization(this WebApplication app)
    {
        app.MapAccountWorkspaces();
        var workspace = app.MapGroup("/api/workspace").RequireAuthorization().AddEndpointFilter<WorkspaceScopeFilter>();
        workspace.MapGet("", async (HttpContext context, WorkspaceStore store, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(await store.GetAsync(WorkspaceScopeFilter.GetScope(context), ct));
        });
        workspace.MapPut("", async (HttpContext context, WorkspaceSnapshot input, WorkspaceStore store, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            try { return Results.Ok(await store.SaveAsync(WorkspaceScopeFilter.GetScope(context), input, ct)); }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
            catch (WorkspaceConflictException) { return Results.Conflict(new { error = "Workspace changed in another tab. Reload the saved workspace before saving again." }); }
        });
        workspace.MapPost("/import", (HttpContext context, WorkspaceImportRequest input, WorkspaceInterchange interchange) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            try
            {
                var result = interchange.Import(input.Format, input.Document);
                WorkspaceValidation.ValidateAndSerialize(result.Workspace);
                return Results.Ok(result);
            }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        });
        workspace.MapPost("/export", (HttpContext context, WorkspaceExportRequest input, WorkspaceInterchange interchange) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            try
            {
                WorkspaceValidation.ValidateAndSerialize(input.Workspace);
                return Results.Ok(interchange.Export(input.Format, input.Workspace));
            }
            catch (WorkspaceValidationException ex) { return Results.BadRequest(new { error = ex.Message }); }
        });

        var history = app.MapGroup("/api/history").RequireAuthorization().AddEndpointFilter<WorkspaceScopeFilter>();
        history.MapGet("", async (HttpContext context, HistoryStore store, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { entries = await store.ListAsync(WorkspaceScopeFilter.GetScope(context), ct) });
        });
        history.MapDelete("", async (HttpContext context, HistoryStore store, CancellationToken ct) =>
            Results.Ok(new { deleted = await store.ClearAsync(WorkspaceScopeFilter.GetScope(context), ct) }));
    }

    internal static int OwnerId(HttpContext context) =>
        int.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) && id > 0
            ? id : throw new InvalidOperationException("Authenticated owner ID is missing.");
}
