using System.Security.Claims;
using System.Security.Cryptography;
using Endpoint.Api.Data;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Endpoint.Api.Auth;

internal static class MfaEndpoints
{
    private static IDataProtector SecretProtector(IDataProtectionProvider provider, int id) =>
        provider.CreateProtector("Endpoint.Totp.Secret.v1", id.ToString());
    private static ITimeLimitedDataProtector EnrollmentProtector(IDataProtectionProvider provider, OwnerAccount owner) =>
        provider.CreateProtector("Endpoint.Totp.Enrollment.v1", owner.Id.ToString(), owner.SessionVersion.ToString()).ToTimeLimitedDataProtector();

    internal static void Map(RouteGroupBuilder auth)
    {
        var mfa = auth.MapGroup("/mfa").RequireAuthorization();
        mfa.MapGet("/status", async (HttpContext context, EndpointDbContext db, CancellationToken ct) =>
        {
            context.Response.Headers.CacheControl = "no-store";
            var owner = await db.OwnerAccounts.SingleAsync(x => x.Id == OwnerId(context), ct);
            return Results.Ok(new { enabled = owner.TotpProtectedSecret is not null, recoveryCodesRemaining = owner.RecoveryCodeHashes.Length });
        });
        mfa.MapPost("/setup", SetupAsync).RequireRateLimiting("mfa");
        mfa.MapPost("/enable", EnableAsync).RequireRateLimiting("mfa");
        mfa.MapPost("/disable", DisableAsync).RequireRateLimiting("mfa");
    }

    private static int OwnerId(HttpContext context) => int.Parse(context.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static bool PasswordValid(OwnerAccount owner, string? password, IPasswordHasher<OwnerAccount> hasher) =>
        password is { Length: <= 128 } && hasher.VerifyHashedPassword(owner, owner.PasswordHash, password) != PasswordVerificationResult.Failed;
    private static IResult InvalidPassword() => Results.Json(new { error = "Incorrect password." }, statusCode: 401);
    private static IResult InvalidFactor() => Results.Json(new { error = "Invalid or already-used code. Wait for a new code or use a recovery code.", code = "two_factor_required" }, statusCode: 401);
    private static IResult Locked() => Results.Json(new { error = "Too many code attempts. Try again in five minutes." }, statusCode: 429);
    private static async Task<OwnerAccount> LockedOwner(HttpContext context, EndpointDbContext db, CancellationToken ct) =>
        (await db.OwnerAccounts.FromSqlInterpolated($"""SELECT * FROM "OwnerAccounts" WHERE "Id" = {OwnerId(context)} FOR UPDATE""").ToListAsync(ct)).Single();
    private static bool CurrentSession(HttpContext context, OwnerAccount owner) =>
        (context.User.FindFirstValue("endpoint_session_version") ?? "0") == owner.SessionVersion.ToString();

    private static async Task<IResult> SetupAsync(PasswordRequest request, HttpContext context, EndpointDbContext db,
        IDataProtectionProvider protection, IPasswordHasher<OwnerAccount> hasher, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";
        var owner = await db.OwnerAccounts.SingleAsync(x => x.Id == OwnerId(context), ct);
        if (!CurrentSession(context, owner)) return Results.Unauthorized();
        if (!PasswordValid(owner, request.Password, hasher)) return InvalidPassword();
        if (owner.TotpProtectedSecret is not null) return Results.Conflict(new { error = "Two-factor authentication is already enabled." });
        var secret = Totp.NewSecret();
        return Results.Ok(new { secret, enrollment = EnrollmentProtector(protection, owner).Protect(secret, TimeSpan.FromMinutes(10)),
            uri = $"otpauth://totp/Endpoint:{Uri.EscapeDataString(owner.Username)}?secret={secret}&issuer=Endpoint&algorithm=SHA1&digits=6&period=30" });
    }

    private static async Task<IResult> EnableAsync(EnableRequest request, HttpContext context, EndpointDbContext db,
        IDataProtectionProvider protection, IPasswordHasher<OwnerAccount> hasher, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var owner = await LockedOwner(context, db, ct);
        if (!CurrentSession(context, owner)) return Results.Unauthorized();
        if (!PasswordValid(owner, request.Password, hasher)) return InvalidPassword();
        if (owner.TotpProtectedSecret is not null) return Results.Conflict(new { error = "Two-factor authentication is already enabled." });
        if (owner.MfaLockedUntil > DateTimeOffset.UtcNow) return Locked();
        if (request.Enrollment is not { Length: > 0 and <= 2048 }) return Results.BadRequest(new { error = "Start a new setup." });
        string secret;
        try { secret = EnrollmentProtector(protection, owner).Unprotect(request.Enrollment); }
        catch (CryptographicException) { return Results.BadRequest(new { error = "Setup expired or invalid. Start a new setup." }); }
        var step = Totp.Verify(secret, request.Code, -1, DateTimeOffset.UtcNow);
        if (step is null)
        {
            RecordFailure(owner);
            await db.SaveChangesAsync(ct); await transaction.CommitAsync(ct);
            return InvalidFactor();
        }
        var codes = Totp.NewRecoveryCodes();
        owner.TotpProtectedSecret = SecretProtector(protection, owner.Id).Protect(secret);
        owner.RecoveryCodeHashes = codes.Select(Totp.RecoveryHash).ToArray();
        owner.LastTotpStep = step.Value;
        owner.SessionVersion++;
        ClearFailures(owner);
        await db.SaveChangesAsync(ct); await transaction.CommitAsync(ct);
        await AuthEndpoints.SignInAsync(context, owner);
        return Results.Ok(new { enabled = true, recoveryCodes = codes });
    }

    private static async Task<IResult> DisableAsync(DisableRequest request, HttpContext context, EndpointDbContext db,
        IDataProtectionProvider protection, IPasswordHasher<OwnerAccount> hasher, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var owner = await LockedOwner(context, db, ct);
        if (!CurrentSession(context, owner)) return Results.Unauthorized();
        if (!PasswordValid(owner, request.Password, hasher)) return InvalidPassword();
        if (owner.TotpProtectedSecret is null) return Results.Conflict(new { error = "Two-factor authentication is not enabled." });
        var result = CheckFactor(owner, request.Code, protection);
        if (result is not null) { await db.SaveChangesAsync(ct); await transaction.CommitAsync(ct); return result; }
        owner.TotpProtectedSecret = null;
        owner.RecoveryCodeHashes = [];
        owner.LastTotpStep = -1;
        owner.SessionVersion++;
        await db.SaveChangesAsync(ct); await transaction.CommitAsync(ct);
        await AuthEndpoints.SignInAsync(context, owner);
        return Results.Ok(new { enabled = false });
    }

    // Call only inside the account's locked transaction. Consumption of a code,
    // successful verification, and session issuance cannot race concurrent logins.
    internal static IResult? CheckFactor(OwnerAccount owner, string? code, IDataProtectionProvider protection)
    {
        if (owner.MfaLockedUntil > DateTimeOffset.UtcNow) return Locked();
        if (owner.MfaLockedUntil is not null) ClearFailures(owner);
        if (code is { Length: <= 64 })
        {
            var step = Totp.Verify(SecretProtector(protection, owner.Id).Unprotect(owner.TotpProtectedSecret!), code.Trim(), owner.LastTotpStep, DateTimeOffset.UtcNow);
            if (step is not null)
            {
                owner.LastTotpStep = step.Value;
                ClearFailures(owner);
                return null;
            }
            var normalized = code.Trim().Replace("-", "");
            if (normalized.Length == 32 && normalized.All(Uri.IsHexDigit))
            {
                var hash = Convert.FromHexString(Totp.RecoveryHash(normalized));
                var index = Array.FindIndex(owner.RecoveryCodeHashes, stored =>
                    CryptographicOperations.FixedTimeEquals(Convert.FromHexString(stored), hash));
                if (index >= 0)
                {
                    owner.RecoveryCodeHashes = owner.RecoveryCodeHashes.Where((_, i) => i != index).ToArray();
                    ClearFailures(owner);
                    return null;
                }
            }
        }
        RecordFailure(owner);
        return InvalidFactor();
    }

    private static void RecordFailure(OwnerAccount owner)
    {
        if (owner.MfaLockedUntil is not null && owner.MfaLockedUntil <= DateTimeOffset.UtcNow) ClearFailures(owner);
        owner.MfaFailedAttempts++;
        if (owner.MfaFailedAttempts >= 5) owner.MfaLockedUntil = DateTimeOffset.UtcNow.AddMinutes(5);
    }
    private static void ClearFailures(OwnerAccount owner) { owner.MfaFailedAttempts = 0; owner.MfaLockedUntil = null; }
    private sealed record PasswordRequest(string? Password);
    private sealed record EnableRequest(string? Password, string? Enrollment, string? Code);
    private sealed record DisableRequest(string? Password, string? Code);
}
