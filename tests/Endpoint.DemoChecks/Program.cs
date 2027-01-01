using System.Net;
using System.Text;
using Endpoint.Api.Demo;
using Endpoint.Api.Rest;
using Endpoint.Api.Organization;
using System.Text.Json;
using Microsoft.Extensions.Configuration;

if (args is ["workspace-migration"])
{
    var connection = Environment.GetEnvironmentVariable("ENDPOINT_MIGRATION_TEST_CONNECTION")
        ?? throw new InvalidOperationException("Use a new disposable test database.");
    await WorkspaceMigrationCheck.RunAsync(connection);
    return;
}

var settings = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Endpoint:PublicDemo"] = "true",
    ["Endpoint:AllowedPrivateDestinations"] = "127.0.0.1:5000,localhost:5000"
}).Build();
var policy = new OutboundPolicy(settings);
using var handler = new MockUpstream();
using var demo = new DemoRestExecutor(new RestExecutor(policy, new MockFactory(handler)));

foreach (string path in new[] { "/posts", "/posts/1", "/users", "/users/1/posts", "/comments?postId=1", "/posts/1/comments" })
    demo.Validate(new("GET", DemoRestExecutor.BaseUrl + path, [], null));

foreach (string url in new[]
{
    "http://jsonplaceholder.typicode.com/posts", "https://jsonplaceholder.typicode.com:444/posts",
    "https://jsonplaceholder.typicode.com.evil.invalid/posts", "https://user:pass@jsonplaceholder.typicode.com/posts",
    "https://jsonplaceholder.typicode.com/admin", "https://jsonplaceholder.typicode.com/posts%2f1",
    "https://jsonplaceholder.typicode.com/posts#fragment", "http://127.0.0.1:5000/posts",
    "http://localhost:5000/posts", "http://169.254.169.254/latest/meta-data"
}) ExpectBlocked(() => demo.Validate(new("GET", url, [], null)));

foreach (string header in new[] { "Authorization", "Cookie", "X-Api-Key", "Host", "X-Forwarded-Host", "X-Rewrite-URL" })
    ExpectBlocked(() => demo.Validate(new("GET", DemoRestExecutor.BaseUrl + "/posts",
        [new(header, "not-forwarded")], null)));

Check(handler.Calls == 0, "Rejected requests must not reach upstream.");
var body = "{\"title\":\"actual request\"}";
handler.Status = HttpStatusCode.Created;
var response = await demo.ExecuteAsync(new("POST", DemoRestExecutor.BaseUrl + "/posts",
    [new("Content-Type", "application/json")], body, 15), CancellationToken.None);
Check(response.StatusCode == 201 && response.Body == MockUpstream.Body &&
    response.Headers.Any(header => header.Key == "X-Upstream-Check" && header.Value == "upstream-value"),
    "Demo must relay actual upstream status, body and headers.");
Check(handler.Method == "POST" && handler.RequestBody == body && handler.Calls == 1,
    "Upstream must receive the actual submitted request.");

handler.Status = HttpStatusCode.Redirect;
var redirected = await demo.ExecuteAsync(new("GET", DemoRestExecutor.BaseUrl + "/posts", [], null), CancellationToken.None);
Check(redirected.StatusCode == 302 && handler.Calls == 2 &&
    redirected.Headers.Any(header => header.Key == "Location"), "Redirect response must be relayed, not followed.");

// Bounded global traffic includes calls from the runner.
handler.Status = HttpStatusCode.OK;
for (int i = 2; i < 60; i++)
    await demo.ExecuteAsync(new("GET", DemoRestExecutor.BaseUrl + "/posts", [], null), CancellationToken.None);
var limited = await demo.ExecuteAsync(new("GET", DemoRestExecutor.BaseUrl + "/posts", [], null), CancellationToken.None);
Check(limited.StatusCode == 429 && handler.Calls == 60, "Rate-limited execution must not contact upstream.");

// Public GraphQL is an independently rate-limited, read-only real HTTP transport.
using var graphHandler = new MockUpstream();
using var graphDemo = new DemoRestExecutor(new RestExecutor(policy, new MockFactory(graphHandler)));
const string graphUrl = "https://countries.trevorblades.com/graphql";
RestRequest GraphRequest(string query, string? operation = null) => new("POST", graphUrl,
    [new("Content-Type", "application/json"), new("Accept", "application/graphql-response+json, application/json")],
    JsonSerializer.Serialize(new { query, operationName = operation, variables = new { code = "US" } }));
var allowedGraph = GraphRequest("query Country($code: ID!) { country(code: $code) { name capital } }", "Country");
graphDemo.Validate(allowedGraph);
const string compactSchema = "query EndpointDemoSchema { __schema { queryType { name } types { kind name fields { name type { kind name } args { name } } } } }";
var schemaRequest = allowedGraph with { Body = JsonSerializer.Serialize(new { query = compactSchema, operationName = "EndpointDemoSchema" }) };
graphDemo.Validate(schemaRequest);
ExpectBlocked(() => graphDemo.Validate(GraphRequest(compactSchema, "EndpointDemoSchema"))); // non-empty variables

graphDemo.Validate(GraphRequest("{ countries { code name } }"));
graphDemo.Validate(GraphRequest("query { country(code: \"US\") { ...CountryFields } } fragment CountryFields on Country { name }"));
foreach (var invalidGraph in new[]
{
    allowedGraph with { Url = "http://countries.trevorblades.com/graphql" },
    allowedGraph with { Url = graphUrl + "?token=secret" },
    allowedGraph with { Url = graphUrl + "/" },
    allowedGraph with { Url = "https://countries.trevorblades.com/" },
    allowedGraph with { Url = "https://countries.trevorblades.com:444/graphql" },
    allowedGraph with { Url = "https://user:pass@countries.trevorblades.com/graphql" },
    allowedGraph with { Url = "https://countries.trevorblades.com.evil.invalid/graphql" },
    allowedGraph with { Method = "GET" },
    allowedGraph with { Headers = [new("Authorization", "secret")] },
    allowedGraph with { Headers = [new("Cookie", "secret")] },
    allowedGraph with { Headers = [new("Accept", "secret")] },
    allowedGraph with { Headers = [new("Content-Type", "text/plain")] },
    allowedGraph with { Body = "[{\"query\":\"{ country(code:\\\"US\\\"){name}}\"}]" },
    allowedGraph with { Body = "{\"query\":\"{__typename}\",\"query\":\"mutation { edit }\"}" },
    allowedGraph with { Body = "{\"query\":\"{__typename}\",\"extensions\":{}}" },
    allowedGraph with { Body = "{\"query\":\"{__typename}\",\"variables\":[]}" },
    allowedGraph with { Body = new string('x', 8193) },
    GraphRequest("mutation { fake }"), GraphRequest("subscription { fake }"),
    GraphRequest("query Safe { __typename } mutation Other { fake }", "Safe"),
    GraphRequest("query Safe { __typename } query Other { __typename }", "Safe"),
    GraphRequest("query Safe { __typename }", "Wrong"),
    GraphRequest("{"), GraphRequest("{ __schema { types { name } } }"),
    GraphRequest("{ country(code: \"US\") { continent { countries { name } } } }"),
    GraphRequest("{ countries { languages { name } } }"),
    GraphRequest("{ country(code: \"US\") { ...A } } fragment A on Country { ...A }"),
    GraphRequest("{ country(code: \"US\") { ...Missing } }"),
    GraphRequest("{ a { b { c { d { e { f } } } } } }"),
    GraphRequest("{ " + string.Join(' ', Enumerable.Range(0, 101).Select(i => $"alias{i}: __typename")) + " }")
}) ExpectBlocked(() => graphDemo.Validate(invalidGraph));
ExpectBlocked(() => graphDemo.ValidateForRun(allowedGraph));
Check(graphHandler.Calls == 0, "GraphQL validation and denied runs must not reach upstream.");
var graphResponse = await graphDemo.ExecuteAsync(allowedGraph, CancellationToken.None);
Check(graphResponse.StatusCode == 200 && graphResponse.Body == MockUpstream.Body && graphHandler.RequestBody == allowedGraph.Body,
    "GraphQL queries relay the actual upstream data and request envelope.");
graphHandler.Status = HttpStatusCode.BadRequest;
var graphError = await graphDemo.ExecuteAsync(GraphRequest("{ unknownField }"), CancellationToken.None);
Check(graphError.StatusCode == 400 && graphError.Body == MockUpstream.Body, "Upstream GraphQL errors are relayed.");
graphHandler.Status = HttpStatusCode.OK;
for (int i = 2; i < 8; i++) await graphDemo.ExecuteAsync(allowedGraph, CancellationToken.None);
var graphLimited = await graphDemo.ExecuteAsync(allowedGraph, CancellationToken.None);
Check(graphLimited.StatusCode == 429 && graphHandler.Calls == 8, "GraphQL demo traffic has a strict independent shared cap.");
var restAfterGraph = await graphDemo.ExecuteAsync(new("GET", DemoRestExecutor.BaseUrl + "/posts", [], null), CancellationToken.None);
Check(restAfterGraph.StatusCode == 200 && graphHandler.Calls == 9, "GraphQL limiter must not consume the REST allowance.");

// Request-specific metadata remains private workspace state; serialized snapshots
// retain it, but interchange exports never disclose auth, notes or test values.
var metadata = new WorkspaceRequest("request", "collection", null, "Private request", "GET", "https://postman-echo.com/get",
    null, [], [], 15, "json", new("apiKey", null, "unit-test-private-credential", "opaque-key", "query"),
    "unit-test-private-note", [new("body", "", "unit-test-private-assertion")]);
var document = new WorkspaceDocument([new("collection", "Collection")], [], [metadata], [], null);
var serialized = WorkspaceValidation.ValidateAndSerialize(document);
var roundTrip = JsonSerializer.Deserialize<WorkspaceDocument>(serialized, WorkspaceValidation.JsonOptions)!;
Check(roundTrip.Requests[0].Auth?.Value == "unit-test-private-credential" &&
    roundTrip.Requests[0].Description == "unit-test-private-note" &&
    roundTrip.Requests[0].Assertions?.Single().Expected == "unit-test-private-assertion", "Private request metadata should survive serialization.");
foreach (string format in new[] { "postman", "openapi" })
{
    var exported = new WorkspaceInterchange().Export(format, document);
    Check(!exported.Document.Contains("unit-test-private", StringComparison.Ordinal), "Exports must omit private metadata.");
}
try
{
    WorkspaceValidation.ValidateAndSerialize(document with { Requests = [metadata with { Auth = new("unexpected") }] });
    throw new Exception("Invalid auth passed validation.");
}
catch (WorkspaceValidationException) { }

// GraphQL is a private editable body mode. Export must omit arbitrary inline literals
// and incomplete variable text rather than trying to infer sensitive GraphQL values.
var graph = metadata with { Method = "POST", Language = "graphql", Body = JsonSerializer.Serialize(new { query = "mutation { edit(value: \"unit-test-graphql-secret\") }", variables = "{", operationName = "" }) };
var graphDocument = document with { Requests = [graph] };
var graphRoundTrip = JsonSerializer.Deserialize<WorkspaceDocument>(WorkspaceValidation.ValidateAndSerialize(graphDocument), WorkspaceValidation.JsonOptions)!;
Check(graphRoundTrip.Requests.Single().Language == "graphql" && graphRoundTrip.Requests.Single().Body == graph.Body, "GraphQL drafts must round-trip intact.");
foreach (string format in new[] { "postman", "openapi" })
{
    var exported = new WorkspaceInterchange().Export(format, graphDocument);
    Check(!exported.Document.Contains("unit-test-graphql-secret", StringComparison.Ordinal), "GraphQL export must omit body secrets.");
    Check(exported.Warnings.Any(w => w.Contains("GraphQL", StringComparison.Ordinal)), "GraphQL export must disclose omitted operation.");
}
try
{
    WorkspaceValidation.ValidateAndSerialize(graphDocument with { Requests = [graph with { Method = "GET" }] });
    throw new Exception("GraphQL draft incorrectly accepted GET.");
}
catch (WorkspaceValidationException) { }
var legacy = metadata with { Auth = null, Description = null, Assertions = null };
var legacyJson = JsonSerializer.Serialize(legacy, WorkspaceValidation.JsonOptions);
Check(!legacyJson.Contains("\"auth\"") && !legacyJson.Contains("\"assertions\""), "Legacy optional fields remain omitted.");

Console.WriteLine("PASS: strict REST and GraphQL allowlists, bounded read-only queries, blocked private destinations/headers/runs, upstream relay/errors, redirect non-following, independent rate caps.");

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

static void ExpectBlocked(Action action)
{
    try { action(); }
    catch (RestValidationException) { return; }
    throw new Exception("A prohibited request passed validation.");
}

sealed class MockFactory(MockUpstream handler) : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
}

sealed class MockUpstream : HttpMessageHandler
{
    public const string Body = "{\"upstream\":\"response supplied by mocked transport\"}";
    public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
    public int Calls { get; private set; }
    public string? Method { get; private set; }
    public string? RequestBody { get; private set; }
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Calls++;
        Method = request.Method.Method;
        RequestBody = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
        var response = new HttpResponseMessage(Status) { Content = new StringContent(Body, Encoding.UTF8, "application/json") };
        response.Headers.TryAddWithoutValidation("X-Upstream-Check", "upstream-value");
        if (Status == HttpStatusCode.Redirect) response.Headers.Location = new Uri("https://example.invalid/outside");
        return response;
    }
}
