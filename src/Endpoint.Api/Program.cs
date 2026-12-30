using Endpoint.Api;
using Endpoint.Api.Auth;
using Endpoint.Api.Demo;
using Endpoint.Api.Rest;
using Endpoint.Api.Organization;
using Endpoint.Api.Mcp;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using System.Threading.RateLimiting;
using Endpoint.Api.Data;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 1024 * 1024);
var mode = DeploymentMode.FromConfiguration(builder.Configuration);
builder.Services.AddSingleton(mode);
var connection = builder.Configuration.GetConnectionString("DefaultConnection");
if (string.IsNullOrWhiteSpace(connection))
    throw new InvalidOperationException("Configure ConnectionStrings__DefaultConnection with your PostgreSQL credentials.");
builder.Services.AddDbContext<EndpointDbContext>(options => options.UseNpgsql(connection, p => p.CommandTimeout(5)));
builder.Services.AddProblemDetails();
builder.Services.AddRestWorkspace(mode.PublicDemo);
builder.Services.AddOrganization();
builder.Services.AddMcpWorkspace(mode.PublicDemo);
builder.Services.AddScoped<IPasswordHasher<OwnerAccount>, PasswordHasher<OwnerAccount>>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
{
    options.Cookie.Name = "Endpoint.Session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = mode.PublicDemo ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
    options.ExpireTimeSpan = TimeSpan.FromHours(12);
    options.SlidingExpiration = true;
    options.Events.OnValidatePrincipal = async context =>
    {
        var ownerIdValid = int.TryParse(context.Principal?.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var ownerId);
        var sessionVersion = context.Principal?.FindFirst("endpoint_session_version")?.Value ?? "0";
        if (!ownerIdValid || !int.TryParse(sessionVersion, out var version) ||
            !await context.HttpContext.RequestServices.GetRequiredService<EndpointDbContext>().OwnerAccounts.AnyAsync(x => x.Id == ownerId && x.SessionVersion == version, context.HttpContext.RequestAborted))
            context.RejectPrincipal();
    };
    options.Events.OnRedirectToLogin = context =>
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    };
    options.Events.OnRedirectToAccessDenied = context =>
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return Task.CompletedTask;
    };
});
builder.Services.AddAuthorization();
var dataProtection = builder.Services.AddDataProtection().SetApplicationName(mode.PublicDemo ? "Endpoint.PublicDemo" : "Endpoint");
var keysPath = builder.Configuration["Endpoint:DataProtectionKeys"];
if (mode.PublicDemo) dataProtection.PersistKeysToDbContext<EndpointDbContext>();
else if (!string.IsNullOrWhiteSpace(keysPath)) dataProtection.PersistKeysToFileSystem(new DirectoryInfo(keysPath));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddRestRateLimits();
    options.AddMcpRateLimits();
    options.AddPolicy("mfa", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "local",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
    options.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "local",
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 12,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));
});

var app = builder.Build();
app.UseExceptionHandler();
app.Use(SameOriginGuard.InvokeAsync);
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

// Self-hosted mode is for trusted hosts/LAN only; public demo uses simulated outbound operations.
app.Use(async (context, next) =>
{
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    context.Response.Headers["X-Frame-Options"] = "DENY";
    await next();
});

await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<EndpointDbContext>();
    var logger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Database");
    try
    {
        // Migrations execute on the trusted local instance; Compose waits for Postgres readiness.
        await db.Database.MigrateAsync();
        logger.LogInformation("Database migrations completed.");
    }
    catch (Exception ex)
    {
        logger.LogError("Database migration failed: {ErrorType}. Check your local connection settings.", ex.GetType().Name);
        throw;
    }
}

app.MapGet("/api/health/live", () => Results.Ok(new { status = "healthy", service = "Endpoint API", version = AppVersion.Current }));
app.MapGet("/api/health", async (EndpointDbContext db, CancellationToken ct) =>
{
    bool connected;
    try { connected = await db.Database.CanConnectAsync(ct); }
    catch { connected = false; }
    var response = new { status = connected ? "healthy" : "unhealthy", service = "Endpoint API", version = AppVersion.Current, database = connected ? "connected" : "unavailable", checkedAt = DateTimeOffset.UtcNow };
    return connected ? Results.Ok(response) : Results.Json(response, statusCode: 503);
});

app.MapOwnerAuthentication();
app.MapRestWorkspace();
app.MapOrganization();
app.MapMcpWorkspace();

app.MapGet("/api/preferences", async (HttpContext context, EndpointDbContext db, CancellationToken ct) =>
{
    var ownerId = OrganizationEndpoints.OwnerId(context);
    var value = await db.WorkspacePreferences.AsNoTracking().SingleOrDefaultAsync(x => x.Id == ownerId, ct);
    return Results.Ok(PreferenceUpdate.From(value));
}).RequireAuthorization();
app.MapPut("/api/preferences", async (PreferenceUpdate update, HttpContext context, EndpointDbContext db, CancellationToken ct) =>
{
    if (update.Theme is not null and not ("dark" or "light")) return Results.BadRequest(new { error = "Theme must be dark or light." });
    if (update.Layout is not null and not ("side" or "stacked")) return Results.BadRequest(new { error = "Layout must be side or stacked." });
    if (update.DefaultTimeoutSeconds is < 1 or > 30) return Results.BadRequest(new { error = "Default timeout must be between 1 and 30 seconds." });
    var ownerId = OrganizationEndpoints.OwnerId(context);
    var value = await db.WorkspacePreferences.FindAsync([ownerId], ct);
    if (value is null)
    {
        value = new() { Id = ownerId };
        db.WorkspacePreferences.Add(value);
    }
    if (update.Theme is not null) value.Theme = update.Theme;
    if (update.Layout is not null) value.Layout = update.Layout;
    if (update.DefaultTimeoutSeconds is not null) value.DefaultTimeoutSeconds = update.DefaultTimeoutSeconds.Value;
    value.UpdatedAt = DateTimeOffset.UtcNow;
    await db.SaveChangesAsync(ct);
    return Results.Ok(PreferenceUpdate.From(value));
}).RequireAuthorization();
app.MapFallback("/api/{**path}", context =>
{
    context.Response.StatusCode = StatusCodes.Status404NotFound;
    return Task.CompletedTask;
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapFallbackToFile("index.html");
app.Run();
public sealed record PreferenceUpdate(string? Theme, string? Layout, int? DefaultTimeoutSeconds)
{
    public static PreferenceUpdate From(WorkspacePreference? value) => new(value?.Theme ?? "dark", value?.Layout ?? "side", value?.DefaultTimeoutSeconds ?? 15);
}
public partial class Program { }
