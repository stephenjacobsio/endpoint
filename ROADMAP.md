# Endpoint roadmap

## 1 — Foundation (current)
.NET 10 Minimal API, React and TypeScript workspace shell, PostgreSQL/EF Core, local Compose stack, health and authenticated preference endpoints, first-run single-owner account setup, CI, and MIT license. REST and MCP views are navigable prototypes: no outbound network execution.

## 2 — Responsible REST execution
Implement request execution using IHttpClientFactory, timeouts, cancellation, authentication, redirect controls, response bounds, address validation/DNS-aware connection policy, and tests before enabling Send.

Add an opt-in **Request Runner** for authorized API traffic simulation once single-request execution is reliable. Configure a total request count and interval in seconds; run sequentially with a delay between requests (no overlapping requests), show live progress, status codes, latency (min/mean/p95/max), success/error counts, and allow cancellation. Validate count and interval on the server, enforce conservative caps and timeouts, prevent concurrent duplicate runs, and apply the same outbound address, authentication, response-size, and redaction policies to each request. Stop on cancellation or rate limiting; make non-idempotent request repetition an explicit confirmation. Verify against a controlled local test endpoint, including timing, errors, and cancellation.

## 3 — REST editor and response inspection
Editable tabs, Monaco integration, environment substitution, diagnostics, syntax-highlighted response modes, and keyboard shortcuts.

## 4 — Organization
Persist collections, folders, requests, environments, and history. Add safe import/export, including Postman/OpenAPI.

## 5 — MCP
Use the official MCP C# SDK for Streamable HTTP. Add server configurations, capabilities, tool discovery and schemas, explicit confirmation for calls, resources, prompts, and redacted protocol logs.

## 6 — Distribution
Cross-platform Compose verification, release automation and versioned Docker Hub images. Publish only after review and security/testing milestones.
