namespace Endpoint.Api.Rest;

public sealed record RequestHeader(string? Key, string? Value, bool Enabled = true);
public sealed record RestRequest(string? Method, string? Url, RequestHeader[]? Headers, string? Body, int TimeoutSeconds = 15);
public sealed record ResponseHeader(string Key, string Value);
public sealed record RestResponse(int StatusCode, string StatusText, double ElapsedMs, string Body, ResponseHeader[] Headers, bool Truncated, string? Error = null, string? HistoryWarning = null);
public sealed record RunRequest(RestRequest? Request, int Count, int IntervalSeconds, bool ConfirmNonIdempotent);
public sealed record RunIteration(int Iteration, int? StatusCode, double ElapsedMs, string? Error);
public sealed record RunStatus(string Id, string State, int Total, int Completed, int Succeeded, int Failed, DateTimeOffset StartedAt,
    DateTimeOffset? FinishedAt, RunIteration[] Results, RestResponse? LastResponse);

public sealed class RestValidationException(string message) : Exception(message);
public sealed class DestinationRejectedException(string message) : Exception(message);
