using System.Text.Json.Serialization;

namespace Endpoint.Api.Organization;

public sealed record WorkspaceCollection(string Id, string Name);
public sealed record WorkspaceFolder(string Id, string CollectionId, string Name, string? ParentFolderId);
public sealed record WorkspaceKeyValue(string Key, string Value, bool Enabled);
public sealed record WorkspaceVariable(string Name, string Value);
public sealed record WorkspaceRequestAssertion(string Type, string Key, string Expected);
public sealed record WorkspaceRequestAuth(string Type, string? Username = null, string? Value = null, string? Key = null, string? Location = null);
public sealed record WorkspaceRequest(string Id, string CollectionId, string? FolderId, string Name,
    string Method, string Url, string? Body, WorkspaceKeyValue[] Query, WorkspaceKeyValue[] Headers,
    int TimeoutSeconds, string Language,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] WorkspaceRequestAuth? Auth = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Description = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] WorkspaceRequestAssertion[]? Assertions = null);
public sealed record WorkspaceEnvironment(string Id, string Name,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? BaseUrl, WorkspaceVariable[] Variables);
public sealed record WorkspaceDocument(WorkspaceCollection[] Collections, WorkspaceFolder[] Folders,
    WorkspaceRequest[] Requests, WorkspaceEnvironment[] Environments, string? SelectedEnvironmentId);
public sealed record WorkspaceSnapshot(long Revision, WorkspaceDocument Workspace);
public sealed record WorkspaceImportRequest(string Format, string Document);
public sealed record WorkspaceExportRequest(string Format, WorkspaceDocument Workspace);
public sealed record WorkspaceImportResult(WorkspaceDocument Workspace, string[] Warnings);
public sealed record WorkspaceExportResult(string Document, string[] Warnings);
public sealed record HistoryEntry(Guid Id, DateTimeOffset CreatedAt, string Method, string Destination,
    int? StatusCode, double ElapsedMs, string? Error, string? RunId);
public sealed class WorkspaceValidationException(string message) : Exception(message);
public sealed class WorkspaceConflictException : Exception { }

public sealed class SavedWorkspace
{
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public long Revision { get; set; }
    public required string ProtectedDocument { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class RequestHistoryEntry
{
    public Guid Id { get; set; }
    public int OwnerId { get; set; }
    public Guid WorkspaceId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public required string Method { get; set; }
    public required string Destination { get; set; }
    public int? StatusCode { get; set; }
    public double ElapsedMs { get; set; }
    public string? Error { get; set; }
    public string? RunId { get; set; }
}
