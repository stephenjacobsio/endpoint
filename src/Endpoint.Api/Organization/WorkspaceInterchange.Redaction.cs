using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Endpoint.Api.Organization;

public sealed partial class WorkspaceInterchange
{
    private static WorkspaceVariable[] ReadVariables(JsonElement values, string keyName, HashSet<string> warnings)
    {
        var variables = new List<WorkspaceVariable>();
        foreach (var variable in ArrayItems(values))
        {
            if (variables.Count >= MaxVariables)
                throw new WorkspaceValidationException("Imported variable count exceeds the supported limit.");
            var key = Text(variable, keyName) ?? Text(variable, "id");
            if (string.IsNullOrWhiteSpace(key) || key.Length > MaxName ||
                !Regex.IsMatch(key, @"^[A-Za-z_][A-Za-z0-9_.-]*$") || variables.Any(v => v.Name == key)) continue;
            // Keep an ordinary baseUrl only when its value is a safe HTTP(S) URL.
            // Preserve ordinary numeric identifiers/pagination values and flags; redact secrets.
            var value = SafeImportedVariable(key, ScalarText(Property(variable, "value")));
            variables.Add(new WorkspaceVariable(key, value));
        }
        if (variables.Count > 0) warnings.Add("Imported safe URLs, numeric identifiers/pagination values and boolean flags are retained; credentials and other values are omitted.");
        return variables.ToArray();
    }

    private static string SafeImportedVariable(string name, string value)
    {
        if (IsSensitiveName(name) || LooksLikeCredential(value)) return "";
        if (name == "baseUrl") return SafeImportedBaseUrl(value);
        var clean = value.Trim();
        if (clean is "true" or "false") return clean;
        if (Regex.IsMatch(name, @"^(?:[A-Za-z_][A-Za-z0-9_.-]*Id|id|_?page|_?limit|offset|count)$", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(clean, @"^[0-9]{1,9}$")) return clean;
        return "";
    }

    private static string SafeImportedBaseUrl(string? value)
    {
        var clean = value?.Trim() ?? "";
        if (clean.Length > MaxUrl || !Uri.TryCreate(clean, UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("http" or "https") || uri.UserInfo.Length != 0 ||
            uri.Query.Length != 0 || uri.Fragment.Length != 0) return "";
        return clean;
    }

    private static WorkspaceKeyValue[] ReadKeyValues(JsonElement entries, HashSet<string> warnings)
    {
        var fields = new List<WorkspaceKeyValue>();
        foreach (var value in ArrayItems(entries))
        {
            if (fields.Count >= MaxFields) throw new WorkspaceValidationException("Imported field count exceeds the supported limit.");
            var key = Text(value, "key");
            if (string.IsNullOrWhiteSpace(key) || key.Length > MaxName) continue;
            fields.Add(SafeField(key, ScalarText(Property(value, "value")), Property(value, "disabled").ValueKind != JsonValueKind.True, warnings));
        }
        return fields.ToArray();
    }

    private static JsonArray ExportKeyValues(WorkspaceKeyValue[] fields)
    {
        var output = new JsonArray();
        foreach (var field in fields)
            output.Add(new JsonObject { ["key"] = field.Key, ["value"] = field.Value, ["disabled"] = !field.Enabled });
        return output;
    }

    private static WorkspaceKeyValue[] MergeQuery(WorkspaceKeyValue[] raw, WorkspaceKeyValue[] structured, HashSet<string> warnings)
    {
        var names = structured.Select(field => field.Key).ToHashSet(StringComparer.Ordinal);
        var fields = structured.Concat(raw.Where(field => !names.Contains(field.Key))).ToArray();
        if (fields.Length > MaxFields) throw new WorkspaceValidationException("Request exceeds the query parameter count limit.");
        return fields.Where(f => !string.IsNullOrWhiteSpace(f.Key)).Select(f => SafeField(f.Key, f.Value, f.Enabled, warnings)).ToArray();
    }

    private static WorkspaceKeyValue SafeExportHeader(WorkspaceKeyValue field, HashSet<string> warnings)
    {
        var sanitized = SafeField(field.Key, field.Value, field.Enabled, warnings);
        if (sanitized.Value.Length != 0 &&
            !new[] { "Accept", "Content-Type", "Accept-Language", "Cache-Control" }
                .Contains(sanitized.Key, StringComparer.OrdinalIgnoreCase))
        {
            warnings.Add("Arbitrary header values were omitted from the export.");
            sanitized = sanitized with { Value = "" };
        }
        return sanitized;
    }

    private static WorkspaceKeyValue SafeField(string key, string value, bool enabled, HashSet<string> warnings)
    {
        if (key.Length > MaxName || value.Length > MaxUrl)
            throw new WorkspaceValidationException("Request field exceeds the interchange limit.");
        if (IsSensitiveName(key) || LooksLikeCredential(value))
        {
            warnings.Add("Sensitive header and query values were omitted.");
            value = "";
        }
        return new WorkspaceKeyValue(key, value, enabled);
    }

    private static string WithQuery(string url, WorkspaceKeyValue[] query)
    {
        var fields = query.Where(f => f.Enabled).Select(f => Uri.EscapeDataString(f.Key) + "=" + Uri.EscapeDataString(f.Value));
        var suffix = string.Join("&", fields);
        return suffix.Length == 0 ? url : url + "?" + suffix;
    }

    private static string SanitizeUrl(string url, HashSet<string> warnings, out WorkspaceKeyValue[] query)
    {
        if (url.Length > MaxUrl) throw new WorkspaceValidationException("Request URL exceeds 4,096 characters.");
        query = [];
        var fragmentIndex = url.IndexOf('#');
        if (fragmentIndex >= 0) url = url[..fragmentIndex];
        var queryIndex = url.IndexOf('?');
        if (queryIndex >= 0)
        {
            var entries = url[(queryIndex + 1)..].Split('&', StringSplitOptions.RemoveEmptyEntries);
            if (entries.Length > MaxFields) throw new WorkspaceValidationException("Request exceeds the query parameter count limit.");
            query = entries.Select(pair =>
            {
                var split = pair.Split('=', 2);
                return SafeField(Uri.UnescapeDataString(split[0]), split.Length == 2 ? Uri.UnescapeDataString(split[1]) : "", true, warnings);
            }).ToArray();
            url = url[..queryIndex];
        }
        var scheme = url.IndexOf("://", StringComparison.Ordinal);
        if (scheme >= 0)
        {
            var schemeName = url[..scheme];
            if (!schemeName.Equals("http", StringComparison.OrdinalIgnoreCase) &&
                !schemeName.Equals("https", StringComparison.OrdinalIgnoreCase) && !schemeName.Contains("{{", StringComparison.Ordinal))
            {
                warnings.Add("Non-HTTP URL destinations were omitted.");
                return "";
            }
            var authorityEnd = url.IndexOf('/', scheme + 3);
            if (authorityEnd < 0) authorityEnd = url.Length;
            var at = url.LastIndexOf('@', authorityEnd - 1, authorityEnd - scheme - 3);
            if (at >= 0)
            {
                warnings.Add("Credentials embedded in URLs were removed.");
                url = url[..(scheme + 3)] + url[(at + 1)..];
            }
        }
        else if (url.StartsWith("//", StringComparison.Ordinal) ||
            (url.Length > 0 && !url.StartsWith('/') && !url.StartsWith("{{", StringComparison.Ordinal)))
        {
            warnings.Add("Unsupported or ambiguous URL destinations were omitted.");
            return "";
        }
        return url;
    }

    private static string? SanitizeBody(string? body, HashSet<string> warnings)
    {
        if (string.IsNullOrWhiteSpace(body)) return null;
        if (Encoding.UTF8.GetByteCount(body) > MaxBodyBytes)
        {
            warnings.Add("Oversized request bodies were omitted.");
            return null;
        }
        try
        {
            using var document = JsonDocument.Parse(body, new JsonDocumentOptions { MaxDepth = 16 });
            if (document.RootElement.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array))
            {
                warnings.Add("Scalar request bodies were omitted because their secrets cannot be reliably identified.");
                return null;
            }
            var sanitized = RedactJson(document.RootElement, warnings).ToJsonString(Pretty);
            if (Encoding.UTF8.GetByteCount(sanitized) > MaxBodyBytes)
            {
                warnings.Add("Formatted request bodies exceeding 64 KiB were omitted.");
                return null;
            }
            return sanitized;
        }
        catch (JsonException)
        {
            warnings.Add("Non-JSON request bodies were omitted because their secrets cannot be reliably identified.");
            return null;
        }
    }

    private static JsonNode RedactJson(JsonElement value, HashSet<string> warnings)
    {
        if (value.ValueKind == JsonValueKind.Object)
        {
            var output = new JsonObject();
            foreach (var property in value.EnumerateObject())
            {
                if (IsSensitiveName(property.Name))
                {
                    warnings.Add("Sensitive JSON body fields were redacted.");
                    output[property.Name] = "";
                }
                else if (property.Value.ValueKind == JsonValueKind.Null) output[property.Name] = null;
                else output[property.Name] = RedactJson(property.Value, warnings);
            }
            return output;
        }
        if (value.ValueKind == JsonValueKind.Array)
        {
            var output = new JsonArray();
            foreach (var child in value.EnumerateArray())
                output.Add(child.ValueKind == JsonValueKind.Null ? null : RedactJson(child, warnings));
            return output;
        }
        if (value.ValueKind == JsonValueKind.String && LooksLikeCredential(value.GetString() ?? ""))
        {
            warnings.Add("Credential-like JSON body values were redacted.");
            return JsonValue.Create("")!;
        }
        return JsonNode.Parse(value.GetRawText()) ?? JsonValue.Create("")!;
    }

    private static bool IsSensitiveName(string name)
    {
        var compact = new string(name.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        return compact.Contains("password") || compact.Contains("passwd") || compact.Contains("secret") ||
            compact.Contains("token") || compact.Contains("apikey") || compact.Contains("accesskey") ||
            compact.Contains("subscriptionkey") || compact.Contains("signature") || compact.Contains("auth") ||
            compact.Contains("credential") || compact.Contains("cookie") || compact.Contains("session") ||
            compact is "auth" or "key" or "sig" or "jwt" or "privatekey" or "pin" or "otp" or "pwd";
    }

    private static bool LooksLikeCredential(string input)
    {
        var value = input.TrimStart();
        return value.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ||
           value.StartsWith("Basic ", StringComparison.OrdinalIgnoreCase) ||
           value.StartsWith("eyJ", StringComparison.Ordinal) ||
           value.StartsWith("-----BEGIN ", StringComparison.Ordinal) ||
           value.StartsWith("sk-", StringComparison.Ordinal) ||
           value.StartsWith("ghp_", StringComparison.Ordinal) ||
           value.StartsWith("github_pat_", StringComparison.Ordinal);
    }

}
