namespace Endpoint.Api.Demo;

public sealed record DeploymentMode(bool PublicDemo, bool AllowRegistration)
{
    public static DeploymentMode FromConfiguration(IConfiguration config)
    {
        var demo = config.GetValue<bool>("Endpoint:PublicDemo");
        return new(demo, demo || config.GetValue<bool>("Endpoint:AllowRegistration"));
    }
}
