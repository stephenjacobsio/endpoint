using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Endpoint.Api.Organization;

/// <summary>Converts bounded JSON documents only. Never performs network requests or persists imported data.</summary>
public sealed partial class WorkspaceInterchange
{
    private const int MaxDocumentBytes = 512 * 1024;
    private const int MaxRequests = 200;
    private const int MaxFolders = 100;
    private const int MaxDepth = 8;
    private const int MaxFields = 50;
    private const int MaxVariables = WorkspaceValidation.MaxEnvironmentVariables;
    private const int MaxName = 128;
    private const int MaxDisplayName = 100;
    private const int MaxUrl = 4096;
    private const int MaxBodyBytes = 64 * 1024;
    private static readonly HashSet<string> Methods = new(StringComparer.OrdinalIgnoreCase)
        { "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS" };
    private static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true };
    private static readonly Regex PathVariable = new(@"(?<!\{)\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}(?!\})", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
    private static readonly Regex TemplateVariable = new(@"\{\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}\}", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

    public WorkspaceImportResult Import(string format, string document)
    {
        if (string.IsNullOrWhiteSpace(document) || Encoding.UTF8.GetByteCount(document) > MaxDocumentBytes)
            throw new WorkspaceValidationException("Import must be a JSON document no larger than 512 KiB.");
        try
        {
            using var parsed = JsonDocument.Parse(document, new JsonDocumentOptions { MaxDepth = 48 });
            if (parsed.RootElement.ValueKind != JsonValueKind.Object)
                throw new WorkspaceValidationException("Import must contain a JSON object.");
            var result = new ImportBuilder();
            switch (format?.ToLowerInvariant())
            {
                case "postman": ImportPostman(parsed.RootElement, result); break;
                case "openapi": ImportOpenApi(parsed.RootElement, result); break;
                default: throw new WorkspaceValidationException("Choose Postman v2 or OpenAPI 3 JSON.");
            }
            if (result.Requests.Count == 0)
                throw new WorkspaceValidationException("No supported HTTP requests were found in the document.");
            var candidate = WorkspaceValidation.NormalizeEnvironmentVariables(result.Build());
            WorkspaceValidation.ValidateAndSerialize(candidate);
            return new WorkspaceImportResult(candidate, result.Warnings.ToArray());
        }
        catch (JsonException)
        {
            throw new WorkspaceValidationException("The supplied document is not valid bounded JSON.");
        }
        catch (InvalidOperationException)
        {
            throw new WorkspaceValidationException("The import contains invalid JSON text values.");
        }
        catch (UriFormatException)
        {
            throw new WorkspaceValidationException("The import contains an invalid URL or reference.");
        }
    }

    public WorkspaceExportResult Export(string format, WorkspaceDocument workspace)
    {
        workspace = WorkspaceValidation.NormalizeEnvironmentVariables(workspace);
        WorkspaceValidation.ValidateAndSerialize(workspace);
        var warnings = new HashSet<string>(StringComparer.Ordinal);
        var output = format?.ToLowerInvariant() switch
        {
            "postman" => ExportPostman(workspace, warnings),
            "openapi" => ExportOpenApi(workspace, warnings),
            _ => throw new WorkspaceValidationException("Choose Postman v2 or OpenAPI 3 JSON.")
        };
        warnings.Add("Review arbitrary URL, query and JSON example values for sensitive information before sharing exports.");
        var document = output.ToJsonString(Pretty);
        if (Encoding.UTF8.GetByteCount(document) > MaxDocumentBytes)
            throw new WorkspaceValidationException("Export exceeds 512 KiB. Select a smaller collection or fewer requests.");
        return new WorkspaceExportResult(document, warnings.ToArray());
    }

    private static JsonElement Property(JsonElement item, string name)
        => item.ValueKind == JsonValueKind.Object && item.TryGetProperty(name, out var property) ? property : default;
    private static string? Text(JsonElement item, string name)
        => Property(item, name) is { ValueKind: JsonValueKind.String } value ? value.GetString() : null;
    private static IEnumerable<JsonElement> ArrayItems(JsonElement array)
        => array.ValueKind == JsonValueKind.Array ? array.EnumerateArray() : [];
    private static string ScalarText(JsonElement value)
        => value.ValueKind switch
        {
            JsonValueKind.String => value.GetString() ?? "",
            JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False => value.GetRawText(),
            _ => ""
        };
    private static string Id() => Guid.NewGuid().ToString("N");
    private static string SafeName(string name)
    {
        var normalized = new string(name.Where(c => !char.IsControl(c)).ToArray()).Trim();
        return normalized.Length == 0 ? "Imported request" : normalized[..Math.Min(MaxDisplayName, normalized.Length)];
    }

    private sealed class ImportBuilder
    {
        private readonly List<WorkspaceCollection> collections = [];
        private readonly List<WorkspaceFolder> folders = [];
        public List<WorkspaceRequest> Requests { get; } = [];
        public List<WorkspaceEnvironment> Environments { get; } = [];
        public HashSet<string> Warnings { get; } = new(StringComparer.Ordinal);

        public WorkspaceCollection Collection(string name)
        {
            var collection = new WorkspaceCollection(Id(), SafeName(name));
            collections.Add(collection);
            return collection;
        }

        public WorkspaceFolder Folder(string collectionId, string name, string? parentId)
        {
            if (folders.Count >= MaxFolders) throw new WorkspaceValidationException("Import exceeds 100 folders.");
            var folder = new WorkspaceFolder(Id(), collectionId, SafeName(name), parentId);
            folders.Add(folder);
            return folder;
        }

        public void Request(string collectionId, string? folderId, string name, string method, string rawUrl,
            WorkspaceKeyValue[] query, WorkspaceKeyValue[] headers, string? body)
        {
            if (Requests.Count >= MaxRequests) throw new WorkspaceValidationException("Import exceeds 200 requests.");
            var url = SanitizeUrl(rawUrl, Warnings, out var rawQuery);
            var safeBody = SanitizeBody(body, Warnings);
            Requests.Add(new WorkspaceRequest(Id(), collectionId, folderId, SafeName(name), method, url, safeBody,
                MergeQuery(rawQuery, query, Warnings), headers, 15, "json"));
        }

        public WorkspaceDocument Build() => new(collections.ToArray(), folders.ToArray(), Requests.ToArray(),
            Environments.ToArray(), Environments.FirstOrDefault()?.Id);
    }
}
