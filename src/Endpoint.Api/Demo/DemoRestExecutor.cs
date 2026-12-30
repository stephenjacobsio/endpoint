using System.Text.Json;
using Endpoint.Api.Rest;

namespace Endpoint.Api.Demo;

// Simulates a small API entirely in-process. The public demo cannot initiate
// network traffic even when a visitor edits URLs, headers or runner inputs.
public sealed class DemoRestExecutor(RestExecutor validator) : IRestExecutor
{
    public Uri Validate(RestRequest? request)
    {
        var uri = validator.Validate(request);
        if (uri.Scheme != "https" || uri.IdnHost != "api.example.test" || uri.Port != 443 ||
            uri.AbsolutePath is not ("/api/shops" or "/api/shops/1"))
            throw new RestValidationException("Public demo: use https://api.example.test/api/shops. Self-host Endpoint for real network requests.");
        return uri;
    }

    public Task<RestResponse> ExecuteAsync(RestRequest request, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var uri = Validate(request);
        int status = request.Method switch { "POST" => 201, "DELETE" => 204, _ => 200 };
        var sample = new { id = 1, name = "CafeLatte", city = "Valencia", open = true };
        object response = uri.AbsolutePath == "/api/shops" && request.Method == "GET"
            ? new[] { sample, new { id = 2, name = "The Daily Grind", city = "Stevenson Ranch", open = true } }
            : sample;
        string body = request.Method is "HEAD" or "DELETE" ? "" : JsonSerializer.Serialize(response);
        return Task.FromResult(new RestResponse(status, status switch { 201 => "Created", 204 => "No Content", _ => "OK" },
            0, body, [new("Content-Type", "application/json"), new("X-Endpoint-Demo", "simulated")], false));
    }
}
