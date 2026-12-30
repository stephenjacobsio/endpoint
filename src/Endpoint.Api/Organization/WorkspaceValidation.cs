using System.Text.Json;

namespace Endpoint.Api.Organization;

public static class WorkspaceValidation
{
    public const int MaxDocumentBytes = 512 * 1024;
    // Legacy workspaces could hold 64 variables plus the separate BaseUrl field.
    public const int MaxEnvironmentVariables = 65;
    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly HashSet<string> Methods = new(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], StringComparer.Ordinal);
    private static readonly HashSet<string> Languages = new(["json", "plaintext", "xml", "html", "graphql"], StringComparer.Ordinal);

    public static string ValidateAndSerialize(WorkspaceDocument? workspace)
    {
        workspace = NormalizeEnvironmentVariables(workspace);
        ValidateCollections(workspace.Collections);
        ValidateFolders(workspace.Folders, workspace.Collections);
        ValidateRequests(workspace.Requests, workspace.Collections, workspace.Folders);
        ValidateEnvironments(workspace.Environments, workspace.SelectedEnvironmentId);
        var json = JsonSerializer.Serialize(workspace, JsonOptions);
        if (System.Text.Encoding.UTF8.GetByteCount(json) > MaxDocumentBytes)
            throw Invalid("Workspace exceeds the 512 KiB size limit.");
        return json;
    }

    // BaseUrl is accepted only as a legacy input. Once normalized, removing the
    // ordinary baseUrl variable will not resurrect a hidden fallback.
    public static WorkspaceDocument NormalizeEnvironmentVariables(WorkspaceDocument? workspace)
    {
        if (workspace is null) throw Invalid("Workspace is required.");
        if (workspace.Environments is null) return workspace;
        return workspace with { Environments = workspace.Environments.Select(NormalizeEnvironment).ToArray() };
    }

    private static WorkspaceEnvironment NormalizeEnvironment(WorkspaceEnvironment environment)
    {
        if (environment is null || environment.Variables is null) return environment!;
        if (environment.BaseUrl is null) return environment;
        var variables = environment.Variables;
        if (!variables.Any(variable => variable?.Name?.Trim() == "baseUrl"))
            variables = [.. variables, new WorkspaceVariable("baseUrl", environment.BaseUrl.Trim())];
        return environment with { BaseUrl = null, Variables = variables };
    }

    private static void ValidateCollections(WorkspaceCollection[]? collections)
    {
        ValidateItems(collections, 20, "collections");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var collection in collections!)
        {
            ValidateId(collection.Id, ids);
            ValidateName(collection.Name);
            if (!names.Add(collection.Name.Trim())) throw Invalid("Collection names must be unique.");
        }
    }

    private static void ValidateFolders(WorkspaceFolder[]? folders, WorkspaceCollection[] collections)
    {
        ValidateItems(folders, 100, "folders");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var collectionIds = collections.Select(c => c.Id).ToHashSet(StringComparer.Ordinal);
        foreach (var folder in folders!)
        {
            ValidateId(folder.Id, ids);
            ValidateName(folder.Name);
            if (!collectionIds.Contains(folder.CollectionId)) throw Invalid("A folder belongs to a missing collection.");
        }
        var lookup = folders!.ToDictionary(f => f.Id, StringComparer.Ordinal);
        foreach (var folder in folders!)
        {
            var seen = new HashSet<string>(StringComparer.Ordinal) { folder.Id };
            string? parentId = folder.ParentFolderId;
            while (parentId is not null)
            {
                if (!lookup.TryGetValue(parentId, out var parent) || parent.CollectionId != folder.CollectionId)
                    throw Invalid("A folder parent is missing or belongs to a different collection.");
                if (!seen.Add(parentId)) throw Invalid("Folders cannot contain themselves.");
                if (seen.Count > 8) throw Invalid("Folders can be at most eight levels deep.");
                parentId = parent.ParentFolderId;
            }
        }
    }

    private static void ValidateRequests(WorkspaceRequest[]? requests, WorkspaceCollection[] collections, WorkspaceFolder[] folders)
    {
        ValidateItems(requests, 200, "requests");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var collectionIds = collections.Select(c => c.Id).ToHashSet(StringComparer.Ordinal);
        var folderLookup = folders.ToDictionary(f => f.Id, StringComparer.Ordinal);
        foreach (var request in requests!)
        {
            ValidateId(request.Id, ids);
            ValidateName(request.Name);
            if (!collectionIds.Contains(request.CollectionId))
                throw Invalid("A request belongs to a missing collection.");
            if (request.FolderId is not null && (!folderLookup.TryGetValue(request.FolderId, out var folder) || folder.CollectionId != request.CollectionId))
                throw Invalid("A request belongs to a missing folder or different collection.");
            if (request.Method is null || !Methods.Contains(request.Method) || request.Language is null || !Languages.Contains(request.Language))
                throw Invalid("A request has an unsupported method or editor language.");
            if (request.Language == "graphql" && request.Method != "POST") throw Invalid("GraphQL requests use HTTP POST.");
            ValidateText(request.Url, 4096, "Request URL");
            if (request.Body is not null && System.Text.Encoding.UTF8.GetByteCount(request.Body) > 64 * 1024)
                throw Invalid("Request body exceeds 64 KiB.");
            if (request.TimeoutSeconds is < 1 or > 30) throw Invalid("Request timeout must be from 1 to 30 seconds.");
            ValidateKeyValues(request.Query, "Query");
            ValidateKeyValues(request.Headers, "Header");
            if (request.Description is not null) ValidateText(request.Description, 8000, "Request notes");
            if (request.Assertions is { } assertions)
            {
                ValidateItems(assertions, 20, "request tests");
                foreach (var assertion in assertions)
                {
                    if (assertion.Type is not ("status" or "time" or "header" or "body" or "json"))
                        throw Invalid("Unsupported response test type.");
                    ValidateText(assertion.Key, 512, "Response test key");
                    ValidateText(assertion.Expected, 4096, "Response test expectation");
                }
            }
            if (request.Auth is { } auth)
            {
                if (auth.Type is not ("none" or "bearer" or "basic" or "apiKey") ||
                    auth.Location is not (null or "header" or "query"))
                    throw Invalid("Unsupported request authentication configuration.");
                ValidateText(auth.Username ?? "", 4096, "Auth username");
                ValidateText(auth.Value ?? "", 4096, "Auth credential");
                ValidateText(auth.Key ?? "", 128, "Auth key name");
            }
        }
    }

    private static void ValidateEnvironments(WorkspaceEnvironment[]? environments, string? selectedEnvironmentId)
    {
        ValidateItems(environments, 30, "environments");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var environment in environments!)
        {
            ValidateId(environment.Id, ids);
            ValidateName(environment.Name);
            if (!names.Add(environment.Name.Trim())) throw Invalid("Environment names must be unique.");
            ValidateItems(environment.Variables, MaxEnvironmentVariables, "environment variables");
            var variableNames = new HashSet<string>(StringComparer.Ordinal);
            foreach (var variable in environment.Variables)
            {
                ValidateText(variable.Name, 128, "Variable name");
                ValidateText(variable.Value, 32768, "Variable value");
                var name = variable.Name.Trim();
                if (name.Length == 0) continue;
                if (!System.Text.RegularExpressions.Regex.IsMatch(name, "^[A-Za-z_][A-Za-z0-9_.-]*$") ||
                    !variableNames.Add(name)) throw Invalid("Environment variable names are invalid or duplicated.");
            }
        }
        if (selectedEnvironmentId is not null && !ids.Contains(selectedEnvironmentId))
            throw Invalid("The selected environment no longer exists.");
    }

    private static void ValidateKeyValues(WorkspaceKeyValue[]? values, string label)
    {
        ValidateItems(values, 50, label.ToLowerInvariant() + " values");
        foreach (var value in values!)
        {
            ValidateText(value.Key, 128, label + " key");
            ValidateText(value.Value, 4096, label + " value");
        }
    }

    private static void ValidateItems<T>(T[]? items, int maximum, string label) where T : class
    {
        if (items is null || items.Length > maximum || items.Any(item => item is null))
            throw Invalid($"Workspace may contain at most {maximum} valid {label}.");
    }

    private static void ValidateId(string? id, HashSet<string> seen)
    {
        if (string.IsNullOrEmpty(id) || id.Length > 64 || id.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_')) || !seen.Add(id))
            throw Invalid("Workspace IDs must be valid and unique.");
    }
    private static void ValidateName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Trim().Length > 100 || name.Any(char.IsControl))
            throw Invalid("Names must be between 1 and 100 characters.");
    }
    private static void ValidateText(string? text, int maximum, string label)
    {
        if (text is null || text.Length > maximum) throw Invalid($"{label} is invalid or too long.");
    }
    private static WorkspaceValidationException Invalid(string message) => new(message);
}
