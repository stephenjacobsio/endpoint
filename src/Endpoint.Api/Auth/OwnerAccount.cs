namespace Endpoint.Api.Auth;

public sealed class OwnerAccount
{
    public int Id { get; set; }
    public required string Username { get; set; }
    public required string NormalizedUsername { get; set; }
    public required string PasswordHash { get; set; }
    public string? TotpProtectedSecret { get; set; }
    public string[] RecoveryCodeHashes { get; set; } = [];
    public long LastTotpStep { get; set; } = -1;
    public int MfaFailedAttempts { get; set; }
    public DateTimeOffset? MfaLockedUntil { get; set; }
    public int SessionVersion { get; set; }
}
