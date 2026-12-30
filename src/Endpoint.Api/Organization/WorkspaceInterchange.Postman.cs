using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Endpoint.Api.Organization;

public sealed partial class WorkspaceInterchange
{
    private static void ImportPostman(JsonElement root, ImportBuilder result)
    {
        var info = Property(root, "info");
        var schema = Text(info, "schema");
        if (schema is null || !schema.Contains("/collection/", StringComparison.OrdinalIgnoreCase) ||
            !schema.Contains("/v2.", StringComparison.OrdinalIgnoreCase))
            throw new WorkspaceValidationException("This is not a supported Postman v2 collection.");
        var collection = result.Collection(Text(info, "name") ?? "Imported Postman collection");
        ImportPostmanItems(Property(root, "item"), collection.Id, null, 0, result);
        var variables = ReadVariables(Property(root, "variable"), "key", result.Warnings);
        if (variables.Length > 0 || ArrayItems(Property(root, "variable")).Any())
            result.Environments.Add(new WorkspaceEnvironment(Id(), SafeName(collection.Name + " variables"), null, variables));
        result.Warnings.Add("Postman authentication, scripts, tests, certificates and saved responses are not imported.");
    }

    private static void ImportPostmanItems(JsonElement items, string collectionId, string? parentId, int depth, ImportBuilder result)
    {
        if (depth > MaxDepth) throw new WorkspaceValidationException("Postman folder nesting exceeds eight levels.");
        foreach (var item in ArrayItems(items))
        {
            var name = SafeName(Text(item, "name") ?? "Imported request");
            var children = Property(item, "item");
            if (children.ValueKind == JsonValueKind.Array)
            {
                var folder = result.Folder(collectionId, name, parentId);
                ImportPostmanItems(children, collectionId, folder.Id, depth + 1, result);
                continue;
            }
            var request = Property(item, "request");
            if (request.ValueKind == JsonValueKind.String)
            {
                result.Request(collectionId, parentId, name, "GET", request.GetString() ?? "", [], [], null);
                continue;
            }
            if (request.ValueKind != JsonValueKind.Object) continue;
            var method = (Text(request, "method") ?? "GET").ToUpperInvariant();
            if (!Methods.Contains(method))
            {
                result.Warnings.Add("Unsupported HTTP methods were skipped.");
                continue;
            }
            var url = Property(request, "url");
            var raw = url.ValueKind == JsonValueKind.String ? url.GetString() ?? "" : Text(url, "raw") ?? BuildPostmanUrl(url);
            var query = ReadKeyValues(Property(url, "query"), result.Warnings);
            var headers = ReadKeyValues(Property(request, "header"), result.Warnings);
            var body = Property(request, "body");
            var rawBody = Text(body, "mode") == "raw" ? Text(body, "raw") : null;
            if (body.ValueKind == JsonValueKind.Object && rawBody is null)
                result.Warnings.Add("Non-raw Postman bodies were omitted.");
            result.Request(collectionId, parentId, name, method, raw, query, headers, rawBody);
        }
    }

    private static string BuildPostmanUrl(JsonElement url)
    {
        var protocol = Text(url, "protocol") ?? "https";
        var hostElement = Property(url, "host");
        var host = hostElement.ValueKind == JsonValueKind.String
            ? hostElement.GetString() ?? ""
            : string.Join(".", ArrayItems(hostElement).Select(ScalarText));
        var pathElement = Property(url, "path");
        var path = pathElement.ValueKind == JsonValueKind.String
            ? pathElement.GetString() ?? ""
            : string.Join("/", ArrayItems(pathElement).Select(ScalarText));
        if (host.StartsWith("{{", StringComparison.Ordinal)) return host.TrimEnd('/') + "/" + path.TrimStart('/');
        var port = Text(url, "port");
        return protocol + "://" + host + (string.IsNullOrEmpty(port) ? "" : ":" + port) + "/" + path.TrimStart('/');
    }

    private static JsonObject ExportPostman(WorkspaceDocument workspace, HashSet<string> warnings)
    {
        var items = new JsonArray();
        var collections = workspace.Collections ?? [];
        var folderIndex = (workspace.Folders ?? []).ToLookup(f => (f.CollectionId, f.ParentFolderId));
        var requestIndex = (workspace.Requests ?? []).ToLookup(r => (r.CollectionId, r.FolderId));
        foreach (var collection in collections)
        {
            var children = ExportPostmanFolder(folderIndex, requestIndex, collection.Id, null, 0, new HashSet<string>(), warnings);
            if (collections.Length == 1)
                items = children;
            else
                items.Add(new JsonObject { ["name"] = SafeName(collection.Name), ["item"] = children });
        }
        var variables = new JsonArray();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var environment in workspace.Environments ?? [])
        {
            foreach (var variable in environment.Variables ?? [])
                if (seen.Add(variable.Name))
                    variables.Add(new JsonObject { ["key"] = variable.Name, ["value"] = "" });
        }
        if (variables.Count > 0) warnings.Add("Environment and variable values were omitted from the export.");
        warnings.Add("Authentication credentials, sensitive header/query values and uncertain bodies are omitted or redacted.");
        return new JsonObject
        {
            ["info"] = new JsonObject
            {
                ["name"] = collections.Length == 1 ? SafeName(collections[0].Name) : "Endpoint workspace",
                ["schema"] = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
            },
            ["item"] = items,
            ["variable"] = variables
        };
    }

    private static JsonArray ExportPostmanFolder(ILookup<(string, string?), WorkspaceFolder> folderIndex,
        ILookup<(string, string?), WorkspaceRequest> requestIndex, string collectionId, string? folderId,
        int depth, HashSet<string> visited, HashSet<string> warnings)
    {
        if (depth > MaxDepth) throw new WorkspaceValidationException("Folder hierarchy exceeds the export nesting limit.");
        var items = new JsonArray();
        foreach (var folder in folderIndex[(collectionId, folderId)])
        {
            if (!visited.Add(folder.Id)) throw new WorkspaceValidationException("Folder hierarchy contains a cycle.");
            items.Add(new JsonObject
            {
                ["name"] = SafeName(folder.Name),
                ["item"] = ExportPostmanFolder(folderIndex, requestIndex, collectionId, folder.Id, depth + 1, visited, warnings)
            });
            visited.Remove(folder.Id);
        }
        foreach (var request in requestIndex[(collectionId, folderId)])
        {
            if (!Methods.Contains(request.Method)) continue;
            var url = SanitizeUrl(request.Url, warnings, out var urlQuery);
            var query = MergeQuery(urlQuery, request.Query ?? [], warnings);
            var headers = (request.Headers ?? []).Select(h => SafeExportHeader(h, warnings)).ToArray();
            var body = request.Language == "graphql" ? null : SanitizeBody(request.Body, warnings);
            if (request.Language == "graphql") warnings.Add("GraphQL operation bodies were omitted because their inline secrets cannot be reliably identified.");
            var exported = new JsonObject
            {
                ["method"] = request.Method.ToUpperInvariant(),
                ["header"] = ExportKeyValues(headers),
                ["url"] = new JsonObject { ["raw"] = WithQuery(url, query), ["query"] = ExportKeyValues(query) }
            };
            if (body is not null) exported["body"] = new JsonObject { ["mode"] = "raw", ["raw"] = body };
            items.Add(new JsonObject { ["name"] = SafeName(request.Name), ["request"] = exported });
        }
        return items;
    }

}
