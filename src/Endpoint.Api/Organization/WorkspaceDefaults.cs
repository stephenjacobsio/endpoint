namespace Endpoint.Api.Organization;

internal static class WorkspaceDefaults
{
    public static WorkspaceDocument Create(bool publicDemo = false)
    {
        const string collection = "coffee-api";
        var requests = new[]
        {
            CreateRequest("shops", "Coffee shops", "GET", "{{baseUrl}}/api/shops", null,
                [new("limit", "10", true), new("page", "1", true)]),
            CreateRequest("create", "Create shop", "POST", "{{baseUrl}}/api/shops",
                "{\n  \"name\": \"CafeLatte\",\n  \"city\": \"Valencia\",\n  \"open\": true\n}"),
            CreateRequest("update", "Update shop", "PUT", "{{baseUrl}}/api/shops/1",
                "{\n  \"name\": \"CafeLatte\",\n  \"city\": \"Valencia\"\n}"),
            CreateRequest("delete", "Delete shop", "DELETE", "{{baseUrl}}/api/shops/1", null)
        };
        return new WorkspaceDocument([new(collection, "Coffee API")], [], requests,
            [new("local", publicDemo ? "Demo" : "Local", publicDemo ? "https://api.example.test" : "http://localhost:5000", []),
             new("staging", "Staging", "https://staging.example.test", []),
             new("production", "Production", "https://api.example.test", [])], "local");
    }

    private static WorkspaceRequest CreateRequest(string id, string name, string method, string url, string? body,
        WorkspaceKeyValue[]? query = null) => new(id, "coffee-api", null, name, method, url, body,
        query ?? [], [new("Accept", "application/json", true)], 15, "json");
}
