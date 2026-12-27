# Endpoint roadmap

## 1 — Foundation (current)
.NET 10 Minimal API, React and TypeScript workspace shell, PostgreSQL/EF Core, local Compose stack, health and authenticated preference endpoints, first-run single-owner account setup, CI, and MIT license. REST and MCP views are navigable prototypes: no outbound network execution.

## 2 — Responsible REST execution
Implement request execution using IHttpClientFactory, timeouts, cancellation, authentication, redirect controls, response bounds, address validation/DNS-aware connection policy, and tests before enabling Send.

## 3 — REST editor and response inspection
Editable tabs, Monaco integration, environment substitution, diagnostics, syntax-highlighted response modes, and keyboard shortcuts.

## 4 — Organization
Persist collections, folders, requests, environments, and history. Add safe import/export, including Postman/OpenAPI.

## 5 — MCP
Use the official MCP C# SDK for Streamable HTTP. Add server configurations, capabilities, tool discovery and schemas, explicit confirmation for calls, resources, prompts, and redacted protocol logs.

## 6 — Distribution
Cross-platform Compose verification, release automation and versioned Docker Hub images. Publish only after review and security/testing milestones.
