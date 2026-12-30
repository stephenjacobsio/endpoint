using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Endpoint.Api.Organization;

public sealed partial class WorkspaceInterchange
{
    private static void ImportOpenApi(JsonElement root, ImportBuilder result)
    {
        if (Text(root, "openapi") is not { } version || !version.StartsWith("3.", StringComparison.Ordinal))
            throw new WorkspaceValidationException("This is not a supported OpenAPI 3 JSON document.");
        var paths = Property(root, "paths");
        if (paths.ValueKind != JsonValueKind.Object)
            throw new WorkspaceValidationException("OpenAPI import requires a paths object.");
        var collection = result.Collection(Text(Property(root, "info"), "title") ?? "Imported OpenAPI");
        var baseUrl = ReadServer(root);
        var variables = new HashSet<string>(StringComparer.Ordinal);
        foreach (var path in paths.EnumerateObject())
        {
            if (!path.Name.StartsWith('/')) continue;
            var pathItem = ResolveLocalReference(root, path.Value, result.Warnings);
            if (pathItem.ValueKind != JsonValueKind.Object) continue;
            foreach (var operation in pathItem.EnumerateObject())
            {
                var method = operation.Name.ToUpperInvariant();
                if (!Methods.Contains(method) || operation.Value.ValueKind != JsonValueKind.Object) continue;
                var name = Text(operation.Value, "summary") ?? Text(operation.Value, "operationId") ?? method + " " + path.Name;
                var server = ReadServer(operation.Value) ?? ReadServer(pathItem);
                var target = server is null ? "{{baseUrl}}" : server;
                var endpointPath = PathVariable.Replace(path.Name, "{{$1}}");
                foreach (Match parameter in TemplateVariable.Matches(target + endpointPath))
                    if (parameter.Groups[1].Value != "baseUrl") variables.Add(parameter.Groups[1].Value);
                var parameters = ReadOpenApiParameters(root, Property(pathItem, "parameters"), Property(operation.Value, "parameters"), result.Warnings);
                var body = ReadOpenApiBody(root, Property(operation.Value, "requestBody"), result.Warnings);
                var headers = parameters.Headers.ToList();
                if (body is not null && !headers.Any(h => h.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)))
                    headers.Add(new WorkspaceKeyValue("Content-Type", "application/json", true));
                result.Request(collection.Id, null, name, method, target.TrimEnd('/') + endpointPath, parameters.Query, headers.ToArray(), body);
            }
        }
        var safeBase = SanitizeUrl(baseUrl ?? "", result.Warnings, out _);
        foreach (Match variable in TemplateVariable.Matches(safeBase))
            if (variable.Groups[1].Value != "baseUrl") variables.Add(variable.Groups[1].Value);
        if (variables.Count + 1 > MaxVariables) throw new WorkspaceValidationException("OpenAPI path variables exceed the supported limit.");
        result.Environments.Add(new WorkspaceEnvironment(Id(), SafeName(collection.Name + " environment"), null,
            [new WorkspaceVariable("baseUrl", safeBase), .. variables.Select(v => new WorkspaceVariable(v, ""))]));
        result.Warnings.Add("OpenAPI security schemes, remote references, callbacks and webhooks are never fetched or executed.");
        result.Warnings.Add("Review server addresses and fill path variables before using imported requests.");
    }

    private static string? ReadServer(JsonElement owner)
    {
        var server = ArrayItems(Property(owner, "servers")).FirstOrDefault();
        var url = Text(server, "url");
        if (string.IsNullOrWhiteSpace(url)) return null;
        return PathVariable.Replace(url, "{{$1}}");
    }

    private static (WorkspaceKeyValue[] Query, WorkspaceKeyValue[] Headers) ReadOpenApiParameters(
        JsonElement root, JsonElement shared, JsonElement specific, HashSet<string> warnings)
    {
        var query = new Dictionary<string, WorkspaceKeyValue>(StringComparer.Ordinal);
        var headers = new Dictionary<string, WorkspaceKeyValue>(StringComparer.OrdinalIgnoreCase);
        foreach (var definition in ArrayItems(shared).Concat(ArrayItems(specific)))
        {
            var p = ResolveLocalReference(root, definition, warnings);
            if (p.ValueKind != JsonValueKind.Object) continue;
            var name = Text(p, "name");
            var location = Text(p, "in");
            if (string.IsNullOrWhiteSpace(name) || name.Length > MaxName) continue;
            if (location is not ("query" or "header")) continue;
            var value = Property(p, "example");
            if (value.ValueKind == JsonValueKind.Undefined) value = Property(ResolveLocalReference(root, Property(p, "schema"), warnings), "default");
            var field = SafeField(name, ScalarText(value), true, warnings);
            if (location == "query") query[name] = field; else headers[name] = field;
        }
        if (query.Count > MaxFields || headers.Count > MaxFields)
            throw new WorkspaceValidationException("OpenAPI operation exceeds the parameter count limit.");
        return (query.Values.ToArray(), headers.Values.ToArray());
    }

    private static string? ReadOpenApiBody(JsonElement root, JsonElement requestBody, HashSet<string> warnings)
    {
        requestBody = ResolveLocalReference(root, requestBody, warnings);
        var content = Property(requestBody, "content");
        var json = Property(content, "application/json");
        if (json.ValueKind != JsonValueKind.Object) return null;
        var example = Property(json, "example");
        if (example.ValueKind == JsonValueKind.Undefined)
        {
            var examples = Property(json, "examples");
            if (examples.ValueKind == JsonValueKind.Object)
                example = Property(examples.EnumerateObject().FirstOrDefault().Value, "value");
        }
        if (example.ValueKind != JsonValueKind.Undefined) return example.GetRawText();
        var schema = Property(json, "schema");
        if (schema.ValueKind != JsonValueKind.Object) return null;
        var budget = 250;
        var sample = SchemaSample(root, schema, 0, ref budget, warnings);
        return sample?.ToJsonString(Pretty);
    }

    private static JsonElement ResolveLocalReference(JsonElement root, JsonElement value, HashSet<string> warnings)
    {
        var visited = new HashSet<string>(StringComparer.Ordinal);
        while (Text(value, "$ref") is { } reference)
        {
            if (!reference.StartsWith("#/", StringComparison.Ordinal) || reference.Length > 4096)
            {
                warnings.Add("External OpenAPI references were omitted; no remote document is fetched.");
                return default;
            }
            if (visited.Count >= MaxDepth || !visited.Add(reference))
            {
                warnings.Add("Recursive or overly deep OpenAPI references were omitted.");
                return default;
            }
            var segments = Uri.UnescapeDataString(reference[2..]).Split('/');
            if (segments.Length > 24)
            {
                warnings.Add("Overly deep OpenAPI references were omitted.");
                return default;
            }
            value = root;
            foreach (var segment in segments)
            {
                var name = segment.Replace("~1", "/", StringComparison.Ordinal).Replace("~0", "~", StringComparison.Ordinal);
                if (value.ValueKind == JsonValueKind.Object)
                    value = Property(value, name);
                else if (value.ValueKind == JsonValueKind.Array && int.TryParse(name, out var index) &&
                    index >= 0 && index < value.GetArrayLength())
                    value = value[index];
                else value = default;
                if (value.ValueKind == JsonValueKind.Undefined) break;
            }
            if (value.ValueKind == JsonValueKind.Undefined)
            {
                warnings.Add("Unresolved local OpenAPI references were omitted.");
                return default;
            }
        }
        return value;
    }

    private static JsonNode? SchemaSample(JsonElement root, JsonElement schema, int depth, ref int budget, HashSet<string> warnings)
    {
        if (depth > MaxDepth || --budget < 0)
        {
            warnings.Add("Complex or recursive schema examples were truncated.");
            return null;
        }
        schema = ResolveLocalReference(root, schema, warnings);
        if (schema.ValueKind != JsonValueKind.Object) return null;
        var example = Property(schema, "example");
        if (example.ValueKind == JsonValueKind.Undefined) example = Property(schema, "default");
        if (example.ValueKind != JsonValueKind.Undefined) return JsonNode.Parse(example.GetRawText());
        var properties = Property(schema, "properties");
        if (properties.ValueKind == JsonValueKind.Object)
        {
            var obj = new JsonObject();
            foreach (var property in properties.EnumerateObject().Take(MaxFields))
                obj[property.Name] = IsSensitiveName(property.Name) ? JsonValue.Create("") : SchemaSample(root, property.Value, depth + 1, ref budget, warnings);
            return obj;
        }
        return Text(schema, "type") switch
        {
            "array" => new JsonArray(),
            "integer" or "number" => JsonValue.Create(0),
            "boolean" => JsonValue.Create(false),
            "string" => JsonValue.Create(""),
            "object" => new JsonObject(),
            _ => null
        };
    }

    private static JsonObject ExportOpenApi(WorkspaceDocument workspace, HashSet<string> warnings)
    {
        var paths = new JsonObject();
        var exportedCount = 0;
        foreach (var request in workspace.Requests ?? [])
        {
            if (!Methods.Contains(request.Method)) continue;
            var url = SanitizeUrl(request.Url, warnings, out var urlQuery);
            var (server, path) = SplitServerPath(url);
            if (path is null)
            {
                warnings.Add("Requests with invalid or unresolved URL structure were skipped.");
                continue;
            }
            path = TemplateVariable.Replace(path, "{$1}");
            if (path.Contains("{{", StringComparison.Ordinal))
            {
                warnings.Add("Unsupported URL templates were skipped.");
                continue;
            }
            if (paths[path] is not JsonObject operations)
            {
                operations = new JsonObject();
                paths[path] = operations;
            }
            var method = request.Method.ToLowerInvariant();
            if (operations.ContainsKey(method))
            {
                warnings.Add("Duplicate method/path combinations were omitted from OpenAPI export; Postman preserves duplicates.");
                continue;
            }
            var parameters = new JsonArray();
            var pathNames = new HashSet<string>(StringComparer.Ordinal);
            foreach (Match match in PathVariable.Matches(path))
                if (pathNames.Add(match.Groups[1].Value))
                    parameters.Add(OpenApiParameter(match.Groups[1].Value, "path", true, ""));
            var query = MergeQuery(urlQuery, request.Query ?? [], warnings);
            foreach (var field in query.Where(f => f.Enabled).GroupBy(f => f.Key, StringComparer.Ordinal).Select(g => g.First()))
                parameters.Add(OpenApiParameter(field.Key, "query", false, field.Value));
            foreach (var field in (request.Headers ?? []).Where(h => h.Enabled)
                .GroupBy(h => h.Key, StringComparer.OrdinalIgnoreCase).Select(g => g.First()))
            {
                // OpenAPI does not represent these reserved headers as parameters.
                if (field.Key.Equals("Accept", StringComparison.OrdinalIgnoreCase) ||
                    field.Key.Equals("Authorization", StringComparison.OrdinalIgnoreCase) ||
                    field.Key.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)) continue;
                var sanitized = SafeExportHeader(field, warnings);
                parameters.Add(OpenApiParameter(sanitized.Key, "header", false, sanitized.Value));
            }
            var operation = new JsonObject
            {
                ["summary"] = SafeName(request.Name),
                ["parameters"] = parameters,
                ["servers"] = new JsonArray(new JsonObject { ["url"] = server }),
                ["responses"] = new JsonObject { ["default"] = new JsonObject { ["description"] = "Response" } }
            };
            var body = request.Language == "graphql" ? null : SanitizeBody(request.Body, warnings);
            if (request.Language == "graphql") warnings.Add("GraphQL operation bodies were omitted because their inline secrets cannot be reliably identified.");
            if (body is not null && method is not ("get" or "head"))
                operation["requestBody"] = new JsonObject { ["content"] = new JsonObject
                    { ["application/json"] = new JsonObject { ["example"] = JsonNode.Parse(body) } } };
            operations[method] = operation;
            exportedCount++;
        }
        if (exportedCount == 0) throw new WorkspaceValidationException("No representable HTTP operations were selected for OpenAPI export.");
        warnings.Add("OpenAPI export describes request operations, not response schemas. Variable values, auth and sensitive values are omitted.");
        return new JsonObject
        {
            ["openapi"] = "3.0.3",
            ["info"] = new JsonObject { ["title"] = "Endpoint workspace", ["version"] = "1.0.0" },
            ["paths"] = paths
        };
    }

    private static (string Server, string? Path) SplitServerPath(string url)
    {
        if (url.StartsWith("{{baseUrl}}", StringComparison.Ordinal))
        {
            var relative = url["{{baseUrl}}".Length..];
            return ("https://example.invalid", relative.Length == 0 ? "/" : relative.StartsWith('/') ? relative : null);
        }
        var schemeIndex = url.IndexOf("://", StringComparison.Ordinal);
        if (schemeIndex < 0) return ("https://example.invalid", null);
        var pathIndex = url.IndexOf('/', schemeIndex + 3);
        var server = pathIndex < 0 ? url : url[..pathIndex];
        if (!Uri.TryCreate(server, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") ||
            uri.UserInfo.Length != 0 || server.Contains("{{", StringComparison.Ordinal))
            return ("https://example.invalid", null);
        return (server, pathIndex < 0 ? "/" : url[pathIndex..]);
    }

    private static JsonObject OpenApiParameter(string name, string location, bool required, string example)
    {
        var parameter = new JsonObject
        {
            ["name"] = name,
            ["in"] = location,
            ["required"] = required,
            ["schema"] = new JsonObject { ["type"] = "string" }
        };
        if (!string.IsNullOrEmpty(example)) parameter["example"] = example;
        return parameter;
    }

}
