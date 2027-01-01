using System.Text;
using System.Text.Json;
using GraphQLParser;
using GraphQLParser.AST;
using GraphQLParser.Exceptions;
using Endpoint.Api.Rest;

namespace Endpoint.Api.Demo;

/// <summary>Conservative policy for a shared, read-only public GraphQL sandbox.</summary>
internal static class DemoGraphQlPolicy
{
    public const string Host = "countries.trevorblades.com";
    public const string Path = "/graphql";
    private const int MaxBodyBytes = 8 * 1024;
    private const int MaxFieldCost = 1_500;
    private const int MaxSelections = 100;
    // Endpoint's bounded public Inspect schema operation, and not a preloaded request.
    // This exact operation is permitted separately from ordinary queries so schema
    // inspection cannot be turned into a recursively expanding introspection query.
    internal const string SchemaQuery = "query EndpointDemoSchema { __schema { queryType { name } types { kind name fields { name type { kind name } args { name } } } } }";

    public static bool IsHost(string host) => host.Equals(Host, StringComparison.OrdinalIgnoreCase);

    public static void Validate(Uri uri, RestRequest request)
    {
        if (uri.Scheme != "https" || uri.Port != 443 || uri.AbsolutePath != Path ||
            !string.IsNullOrEmpty(uri.Query) || request.Method != "POST")
            Reject("Use HTTPS Countries GraphQL at /graphql with POST and no URL parameters.");
        if (request.Body is null || Encoding.UTF8.GetByteCount(request.Body) > MaxBodyBytes)
            Reject("Provide a GraphQL JSON body no larger than 8 KB.");
        foreach (var header in request.Headers ?? [])
        {
            if (!header.Enabled) continue;
            var permitted = header.Key!.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)
                ? header.Value == "application/json"
                : header.Key.Equals("Accept", StringComparison.OrdinalIgnoreCase) &&
                    header.Value is "application/json" or "application/graphql-response+json" or "application/graphql-response+json, application/json";
            if (!permitted) Reject("GraphQL demo accepts only JSON Content-Type and Accept headers. Do not send credentials.");
        }

        try
        {
            using var json = JsonDocument.Parse(request.Body!, new JsonDocumentOptions { MaxDepth = 16 });
            if (json.RootElement.ValueKind != JsonValueKind.Object)
                Reject("Send one GraphQL JSON operation, not a batch.");
            string? query = null, operationName = null;
            bool hasVariables = false;
            var keys = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in json.RootElement.EnumerateObject())
            {
                if (!keys.Add(property.Name)) Reject("Duplicate GraphQL envelope property.");
                switch (property.Name)
                {
                    case "query" when property.Value.ValueKind == JsonValueKind.String:
                        query = property.Value.GetString(); break;
                    case "operationName" when property.Value.ValueKind is JsonValueKind.String or JsonValueKind.Null:
                        operationName = property.Value.GetString(); break;
                    case "variables" when property.Value.ValueKind == JsonValueKind.Object:
                        hasVariables = property.Value.EnumerateObject().Any(); break;
                    default: Reject("Only query, operationName, and a JSON variables object are accepted."); break;
                }
            }
            if (string.IsNullOrWhiteSpace(query)) Reject("Enter a GraphQL query.");
            if (query == SchemaQuery && operationName == "EndpointDemoSchema" && !hasVariables) return;
            ValidateOperation(query!, operationName);
        }
        catch (JsonException) { Reject("GraphQL requests must contain valid JSON."); }
        catch (GraphQLParserException) { Reject("Enter a syntactically valid GraphQL query."); }
    }

    private static void ValidateOperation(string query, string? operationName)
    {
        var document = Parser.Parse(query, new ParserOptions { MaxDepth = 32 });
        var operations = document.Definitions.OfType<GraphQLOperationDefinition>().ToArray();
        if (operations.Length != 1 || operations[0].Operation != OperationType.Query ||
            document.Definitions.Any(definition => definition is not (GraphQLOperationDefinition or GraphQLFragmentDefinition)))
            Reject("The public GraphQL demo accepts one read-only query, not mutations or subscriptions.");
        if (operationName is not null && operationName != operations[0].Name?.StringValue)
            Reject("Operation name must match the single query.");
        var fragments = new Dictionary<string, GraphQLFragmentDefinition>(StringComparer.Ordinal);
        foreach (var fragment in document.Definitions.OfType<GraphQLFragmentDefinition>())
            if (!fragments.TryAdd(fragment.FragmentName.Name.StringValue, fragment))
                Reject("Duplicate GraphQL fragment name.");
        var budget = new QueryBudget(fragments);
        budget.Visit(operations[0].SelectionSet, depth: 1, multiplier: 1);
    }

    private sealed class QueryBudget(Dictionary<string, GraphQLFragmentDefinition> fragments)
    {
        private readonly HashSet<string> activeFragments = new(StringComparer.Ordinal);
        private int selections, cost;
        public void Visit(GraphQLSelectionSet set, int depth, int multiplier)
        {
            if (depth > 5) Reject("Public GraphQL queries support at most five levels.");
            foreach (var selection in set.Selections)
            {
                // Count expanded fragment selections, including aliases. Stop as
                // soon as the budget is exceeded; never expand an unbounded tree.
                if (++selections > MaxSelections) Reject("Public GraphQL query has too many selections.");
                switch (selection)
                {
                    case GraphQLField field:
                        var name = field.Name.StringValue;
                        if (name.StartsWith("__", StringComparison.Ordinal) && name != "__typename")
                            Reject("Use Inspect schema for public GraphQL introspection.");
                        // Nested country lists can repeatedly traverse continent ->
                        // countries -> continent. Do not permit that fan-out.
                        if (depth > 1 && name is "countries" or "continents")
                            Reject("Public GraphQL country and continent lists must be root fields.");
                        cost += multiplier;
                        if (cost > MaxFieldCost) Reject("Public GraphQL query is too complex.");
                        if (field.SelectionSet is { } children)
                        {
                            var fanout = name switch
                            {
                                "countries" => 250,
                                "continents" => 7,
                                "languages" => 150,
                                "states" => 100,
                                _ => 1
                            };
                            if (multiplier > MaxFieldCost / fanout)
                                Reject("Public GraphQL query is too complex.");
                            Visit(children, depth + 1, multiplier * fanout);
                        }
                        break;
                    case GraphQLFragmentSpread spread:
                        string key = spread.FragmentName.Name.StringValue;
                        if (!fragments.TryGetValue(key, out var fragment) || !activeFragments.Add(key))
                            Reject("GraphQL fragments must exist and cannot be recursive.");
                        Visit(fragment!.SelectionSet, depth, multiplier);
                        activeFragments.Remove(key);
                        break;
                    case GraphQLInlineFragment inline:
                        Visit(inline.SelectionSet, depth, multiplier); break;
                    default: Reject("Unsupported GraphQL selection."); break;
                }
            }
        }
    }

    [System.Diagnostics.CodeAnalysis.DoesNotReturn]
    private static void Reject(string message) => throw new RestValidationException(message);
}
