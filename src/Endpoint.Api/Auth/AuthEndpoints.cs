using System.Security.Claims;
using Microsoft.AspNetCore.DataProtection;
using Endpoint.Api.Data;
using Endpoint.Api.Demo;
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
        auth.MapGet("/status", async (HttpContext context, EndpointDbContext db, DeploymentMode mode, CancellationToken ct) =>
        {
            OwnerAccount? account = null;
            if (context.User.Identity?.IsAuthenticated == true &&
                int.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
                account = await db.OwnerAccounts.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new
            {
                initialized = await db.OwnerAccounts.AnyAsync(ct),
                authenticated = account is not null,
                username = account?.Username,
                registrationEnabled = mode.AllowRegistration,
                publicDemo = mode.PublicDemo,
                twoFactorEnabled = account?.TotpProtectedSecret is not null
            });
        });
        auth.MapPost("/setup", async (Credentials request, EndpointDbContext db, IPasswordHasher<OwnerAccount> hasher,
            HttpContext context, DeploymentMode mode, CancellationToken ct) =>
            await CreateAccountAsync(request, db, hasher, context, mode, firstAccount: true, ct)).RequireRateLimiting("auth");
        auth.MapPost("/signup", async (Credentials request, EndpointDbContext db, IPasswordHasher<OwnerAccount> hasher,
            HttpContext context, DeploymentMode mode, CancellationToken ct) =>
            await CreateAccountAsync(request, db, hasher, context, mode, firstAccount: false, ct)).RequireRateLimiting("auth");
        auth.MapPost("/login", LoginAsync).RequireRateLimiting("auth");
        MfaEndpoints.Map(auth);
        auth.MapPost("/logout", async (HttpContext context, McpConnectionRegistry registry) =>
        {
            if (context.User.Identity?.IsAuthenticated == true &&
                int.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var ownerId))
                await registry.DisconnectOwnerAsync(ownerId);
            await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.Ok(new { loggedOut = true });
        });
    }

    private static async Task<IResult> CreateAccountAsync(Credentials request, EndpointDbContext db,
        IPasswordHasher<OwnerAccount> hasher, HttpContext context, DeploymentMode mode, bool firstAccount, CancellationToken ct)
    {
        if (!firstAccount && !mode.AllowRegistration)
            return Results.Json(new { error = "Additional registration is disabled for this installation." }, statusCode: 403);
        var username = request.Username?.Trim() ?? "";
        if (username.Length is < 3 or > 64 || username.Any(char.IsControl))
            return Results.BadRequest(new { error = "Choose a username between 3 and 64 characters." });
        if (request.Password is null || request.Password.Length is < 12 or > 128)
            return Results.BadRequest(new { error = "Choose a password between 12 and 128 characters." });

        // Serialize only account creation, including legacy first-owner setup and
        // the small public demo registration quota, across concurrent requests.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync("""LOCK TABLE "OwnerAccounts" IN SHARE ROW EXCLUSIVE MODE;""", ct);
        var count = await db.OwnerAccounts.CountAsync(ct);
        if (firstAccount && count > 0)
            return Results.Conflict(new { error = "This installation already has an owner account." });
        if (mode.PublicDemo && count >= 100)
            return Results.Json(new { error = "This public demo has reached its account limit. Try another time." }, statusCode: 429);
        var normalized = username.ToUpperInvariant();
        if (await db.OwnerAccounts.AnyAsync(account => account.NormalizedUsername == normalized, ct))
            return Results.Conflict(new { error = "Choose a different username." });

        var owner = new OwnerAccount { Username = username, NormalizedUsername = normalized, PasswordHash = "" };
        owner.PasswordHash = hasher.HashPassword(owner, request.Password);
        db.OwnerAccounts.Add(owner);
        try { await db.SaveChangesAsync(ct); await transaction.CommitAsync(ct); }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Results.Conflict(new { error = "Choose a different username." });
        }
        await SignInAsync(context, owner);
        return Results.Ok(new { initialized = true, authenticated = true, username = owner.Username });
    }

    private static async Task<IResult> LoginAsync(Credentials request, EndpointDbContext db,
        IPasswordHasher<OwnerAccount> hasher, HttpContext context, IDataProtectionProvider protection, CancellationToken ct)
    {
        var username = request.Username?.Trim() ?? "";
        if (username.Length > 64 || request.Password is null || request.Password.Length > 128)
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        var normalized = username.ToUpperInvariant();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var owner = (await db.OwnerAccounts.FromSqlInterpolated($"""SELECT * FROM "OwnerAccounts" WHERE "NormalizedUsername" = {normalized} FOR UPDATE""").ToListAsync(ct)).SingleOrDefault();
        if (owner is null)
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        var verification = hasher.VerifyHashedPassword(owner, owner.PasswordHash, request.Password);
        if (verification == PasswordVerificationResult.Failed)
            return Results.Json(new { error = "Invalid username or password." }, statusCode: 401);
        if (owner.TotpProtectedSecret is not null)
        {
            if (string.IsNullOrWhiteSpace(request.SecondFactor))
                return Results.Json(new { error = "Enter your authenticator or recovery code.", code = "two_factor_required" }, statusCode: 401);
            var result = MfaEndpoints.CheckFactor(owner, request.SecondFactor, protection);
            if (result is not null)
            {
                await db.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);
                return result;
            }
        }
        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
        {
            owner.PasswordHash = hasher.HashPassword(owner, request.Password);
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        await SignInAsync(context, owner);
        return Results.Ok(new { initialized = true, authenticated = true, username = owner.Username });
    }

    internal static Task SignInAsync(HttpContext context, OwnerAccount owner)
    {
        var identity = new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, owner.Id.ToString()),
            new Claim(ClaimTypes.Name, owner.Username),
            new Claim("endpoint_session_version", owner.SessionVersion.ToString())
        ], CookieAuthenticationDefaults.AuthenticationScheme);
        return context.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity), new AuthenticationProperties { IsPersistent = true });
    }
    public sealed record Credentials(string? Username, string? Password, string? SecondFactor = null);
}
