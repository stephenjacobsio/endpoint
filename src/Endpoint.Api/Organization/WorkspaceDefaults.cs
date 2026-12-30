using System.Text.Json;
using Endpoint.Api.Demo;

namespace Endpoint.Api.Organization;

internal static class WorkspaceDefaults
{
    private const string CollectionId = "coffee-api";

    public static WorkspaceDocument Create(bool publicDemo = false) =>
        publicDemo ? CreatePublicDemo() : CreateCoffeeWorkspace(false);

    private static WorkspaceDocument CreateCoffeeWorkspace(bool legacyPublicDemo, bool legacyPrivate = false)
    {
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
        return new WorkspaceDocument([new(CollectionId, "Coffee API")], [], requests,
            [Environment("local", legacyPublicDemo ? "Demo" : "Local", legacyPublicDemo ? "https://api.example.test" : "http://localhost:5000"),
             Environment("staging", "Staging", legacyPublicDemo || legacyPrivate ? "https://staging.example.test" : ""),
             Environment("production", "Production", legacyPublicDemo || legacyPrivate ? "https://api.example.test" : "")], "local");
    }

    private static WorkspaceDocument CreatePublicDemo()
    {
        var requests = new[]
        {
            CreateRequest("shops", "List posts", "GET", "{{baseUrl}}/posts", null, [new("_limit", "10", true)]),
            CreateRequest("post", "Get post", "GET", "{{baseUrl}}/posts/1", null),
            CreateRequest("create", "Create post", "POST", "{{baseUrl}}/posts",
                "{\n  \"title\": \"Endpoint post\",\n  \"body\": \"Testing a REST request\",\n  \"userId\": 1\n}"),
            CreateRequest("update", "Update post", "PUT", "{{baseUrl}}/posts/1",
                "{\n  \"id\": 1,\n  \"title\": \"Updated title\",\n  \"body\": \"Updated content\",\n  \"userId\": 1\n}"),
            CreateRequest("patch", "Patch post", "PATCH", "{{baseUrl}}/posts/1", "{\n  \"title\": \"Patched title\"\n}"),
            CreateRequest("delete", "Delete post", "DELETE", "{{baseUrl}}/posts/1", null)
        };
        return new WorkspaceDocument([new(CollectionId, "JSONPlaceholder")], [], requests,
            [Environment("local", "JSONPlaceholder", DemoRestExecutor.BaseUrl)], "local");
    }

    // Lazily replace only untouched legacy public-demo defaults. Customized
    // requests, collections, user-created folders and environments are preserved.
    public static WorkspaceDocument UpgradePublicDemo(WorkspaceDocument workspace)
    {
        if (workspace.Collections is null || workspace.Folders is null || workspace.Requests is null ||
            workspace.Environments is null || workspace.Requests.Any(request => request is null) ||
            workspace.Environments.Any(environment => environment is null) ||
            workspace.Collections.Any(collection => collection is null) || workspace.Folders.Any(folder => folder is null))
            return workspace; // Let normal validation report invalid input.

        var legacy = CreateCoffeeWorkspace(true);
        var replacement = CreatePublicDemo();
        var originalRequests = legacy.Requests.ToDictionary(request => request.Id);
        var newRequests = replacement.Requests.ToDictionary(request => request.Id);
        bool untouchedCollection = workspace.Collections.Any(collection => collection.Id == CollectionId && collection.Name == "Coffee API") &&
            !workspace.Folders.Any(folder => folder.CollectionId == CollectionId) &&
            workspace.Requests.Count(request => request.CollectionId == CollectionId) == legacy.Requests.Length &&
            workspace.Requests.Where(request => request.CollectionId == CollectionId)
                .All(request => originalRequests.TryGetValue(request.Id, out var original) && Same(request, original));

        var requests = workspace.Requests.Select(request =>
            originalRequests.TryGetValue(request.Id, out var original) && Same(request, original)
                ? newRequests[request.Id] : request).ToList();

        if (untouchedCollection && requests.Count <= 198)
        {
            var ids = requests.Select(request => request.Id).ToHashSet(StringComparer.Ordinal);
            requests.AddRange(replacement.Requests.Where(request => ids.Add(request.Id)));
        }

        var environments = workspace.Environments.Select(environment =>
        {
            var original = legacy.Environments.FirstOrDefault(item => item.Id == environment.Id);
            if (original is null || !Same(environment, original)) return environment;
            // Preserve IDs and selection; existing Staging/Production names are
            // retained, but the old placeholder destinations become the safe demo host.
            var proposedName = environment.Id == "local" && !workspace.Environments.Any(item =>
                item.Id != environment.Id && item.Name.Equals("JSONPlaceholder", StringComparison.OrdinalIgnoreCase))
                ? "JSONPlaceholder" : environment.Name;
            return Environment(environment.Id, proposedName, DemoRestExecutor.BaseUrl);
        }).ToArray();

        return workspace with
        {
            Collections = untouchedCollection && !workspace.Collections.Any(collection =>
                collection.Id != CollectionId && collection.Name.Equals("JSONPlaceholder", StringComparison.OrdinalIgnoreCase))
                ? workspace.Collections.Select(collection =>
                collection.Id == CollectionId ? collection with { Name = "JSONPlaceholder" } : collection).ToArray() : workspace.Collections,
            Requests = requests.ToArray(),
            Environments = environments
        };
    }

    public static WorkspaceDocument RemovePrivatePlaceholderOrigins(WorkspaceDocument workspace)
    {
        if (workspace.Environments is null || workspace.Environments.Any(environment => environment is null))
            return workspace;
        var legacy = CreateCoffeeWorkspace(false, legacyPrivate: true).Environments;
        var current = CreateCoffeeWorkspace(false).Environments;
        return workspace with
        {
            Environments = workspace.Environments.Select(environment =>
                legacy.Any(item => item.Id == environment.Id && Same(item, environment))
                    ? current.First(item => item.Id == environment.Id) : environment).ToArray()
        };
    }

    private static bool Same<T>(T left, T right) =>
        JsonSerializer.Serialize(left, WorkspaceValidation.JsonOptions) == JsonSerializer.Serialize(right, WorkspaceValidation.JsonOptions);

    private static WorkspaceEnvironment Environment(string id, string name, string baseUrl) =>
        new(id, name, null, [new("baseUrl", baseUrl)]);

    private static WorkspaceRequest CreateRequest(string id, string name, string method, string url, string? body,
        WorkspaceKeyValue[]? query = null) => new(id, CollectionId, null, name, method, url, body,
        query ?? [], [new("Accept", "application/json", true)], 15, "json");
}
