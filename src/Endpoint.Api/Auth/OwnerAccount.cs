namespace Endpoint.Api.Auth;

public sealed class OwnerAccount
{
    public int Id { get; set; } = 1;
    public required string Username { get; set; }
    public required string NormalizedUsername { get; set; }
    public required string PasswordHash { get; set; }
}
