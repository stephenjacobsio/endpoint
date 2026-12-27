# Endpoint roadmap

## 1 — Foundation (completed)
.NET 10 Minimal API, React and TypeScript workspace shell, PostgreSQL/EF Core, local Compose stack, health and authenticated preference endpoints, first-run single-owner account setup, CI, and MIT license. Delivered the initial REST and MCP navigation shell.

## 2 — Responsible REST execution (completed)
Implemented request execution using IHttpClientFactory, timeouts, cancellation, authentication, redirect controls, response bounds, address validation/DNS-aware connection policy, and tests before enabling Send.

Added an opt-in **Request Runner** for authorized API traffic simulation once single-request execution is reliable. Configure a total request count and interval in seconds; run sequentially with a delay between requests (no overlapping requests), show live progress, status codes, latency (min/mean/p95/max), success/error counts, and allow cancellation. Validate count and interval on the server, enforce conservative caps and timeouts, prevent concurrent duplicate runs, and apply the same outbound address, authentication, response-size, and redaction policies to each request. Stop on cancellation or rate limiting; make non-idempotent request repetition an explicit confirmation. Verify against a controlled local test endpoint, including timing, errors, and cancellation.

## 3 — REST editor and response inspection (completed)
Editable request tabs, lazy local Monaco editing, environment substitution, diagnostics, syntax-highlighted response modes, and keyboard shortcuts. Request Runner includes p95 latency alongside min/mean/max. Persistent collection storage and import/export were delivered in Milestone 4.

## 4 — Organization (completed)
Persist owner-scoped collections, folders, requests, and environments as an encrypted, revisioned PostgreSQL workspace. Support explicit saves, moves, deletion confirmations, bounded redacted history, and selectable Postman v2 / OpenAPI 3 JSON import/export. Imports do not execute requests or fetch remote references.

## 5 — MCP (completed)
Use the official MCP C# SDK for Streamable HTTP. Save encrypted owner server configurations, discover capabilities, tools and schemas, explicitly confirm every tool call, read discovered resources and prompts only on request, and retain bounded redacted protocol history. Use the same guarded outbound connection policy as REST. No automatic execution, remote callback handling, or external resource fetches.

## 6 — Distribution (current)
Image-only Compose installation, versioned Linux amd64/arm64 Docker Hub release automation, and a clean-install CI test of the production image including owner, database and key persistence after container recreation. Publish only after review, successful tests and maintainer authorization.

## 7 — GraphQL workspace (post-MVP)
Add a GraphQL query and mutation editor with variables, schema introspection, and response inspection. Reuse the secure REST transport policy, authentication, timeouts and response bounds where appropriate. This is planned after MVP distribution; no GraphQL functionality is included in the current release.
