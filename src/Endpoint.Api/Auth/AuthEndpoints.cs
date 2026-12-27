using System.Security.Claims;
using Endpoint.Api.Data;
using Endpoint.Api.Mcp;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Endpoint.Api.Auth;

public static class AuthEndpoints
{
    public static void MapOwnerAuthentication(this WebApplication app)
    {
        var auth = app.MapGroup("/api/auth");
        auth.MapGet("/status", async (HttpContext context, EndpointDbContext db, CancellationToken ct) =>
        {
            var owner = await db.OwnerAccounts.AsNoTracking().SingleOrDefaultAsync(ct);
            bool authenticated = owner is not null && context.User.Identity?.IsAuthenticated == true &&
                context.User.FindFirstValue(ClaimTypes.NameIdentifier) == owner.Id.ToString();
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new { initialized = owner is not null, authenticated, username = authenticated ? owner?.Username : null });
        });
        auth.MapPost("/setup", SetupAsync).RequireRateLimiting("auth");
        auth.MapPost("/login", LoginAsync).RequireRateLimiting("auth");
        auth.MapPost("/logout", async (HttpContext context, McpConnectionRegistry registry) =>
        {
            if (context.User.Identity?.IsAuthenticated == true &&
                int.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var ownerId))
                await registry.DisconnectOwnerAsync(ownerId);
            await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.Ok(new { loggedOut = true });
        });
    }

    private static async Task<IResult> SetupAsync(Credentials request, EndpointDbContext db,
        IPasswordHasher<OwnerAccount> hasher, HttpContext context, CancellationToken ct)
    {
        var username = request.Username?.Trim() ?? "";
        if (username.Length is < 3 or > 64 || username.Any(char.IsControl))
            return Results.BadRequest(new { error = "Choose a username between 3 and 64 characters." });
        if (request.Password is null || request.Password.Length is < 12 or > 128)
            return Results.BadRequest(new { error = "Choose a password between 12 and 128 characters." });
        if (await db.OwnerAccounts.AnyAsync(ct))
            return Results.Conflict(new { error = "This installation already has an owner account." });

        var owner = new OwnerAccount { Username = username, NormalizedUsername = username.ToUpperInvariant(), PasswordHash = "" };
        owner.PasswordHash = hasher.HashPassword(owner, request.Password);
        db.OwnerAccounts.Add(owner);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Results.Conflict(new { error = "This installation already has an owner account." });
        }
        await SignInAsync(context, owner);
        return Results.Ok(new { initialized = true, authenticated = true, username = owner.Username });
    }

    private static async Task<IResult> LoginAsync(Credentials request, EndpointDbContext db,
        IPasswordHasher<OwnerAccount> hasher, HttpContext context, CancellationToken ct)
    {
        var username = request.Username?.Trim() ?? "";
        if (username.Length > 64 || request.Password is null || request.Password.Length > 128)
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        var owner = await db.OwnerAccounts.SingleOrDefaultAsync(ct);
        if (owner is null || owner.NormalizedUsername != username.ToUpperInvariant())
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        var verification = hasher.VerifyHashedPassword(owner, owner.PasswordHash, request.Password);
        if (verification == PasswordVerificationResult.Failed)
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
        {
            owner.PasswordHash = hasher.HashPassword(owner, request.Password);
            await db.SaveChangesAsync(ct);
        }
        await SignInAsync(context, owner);
        return Results.Ok(new { initialized = true, authenticated = true, username = owner.Username });
    }

    private static Task SignInAsync(HttpContext context, OwnerAccount owner)
    {
        var identity = new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, owner.Id.ToString()),
            new Claim(ClaimTypes.Name, owner.Username)
        ], CookieAuthenticationDefaults.AuthenticationScheme);
        return context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity), new AuthenticationProperties { IsPersistent = true });
    }
    public sealed record Credentials(string? Username, string? Password);
}
