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

## 6 — Distribution (implemented)
Image-only Compose installation, versioned Linux amd64/arm64 Docker Hub release automation, and a clean-install CI test of the production image including owner, database and key persistence after container recreation. Publish only after review, successful tests and maintainer authorization.

## 7 — GraphQL workspace (implemented)
Add a GraphQL query and mutation editor with variables, schema introspection, and response inspection. Reuse the secure REST transport policy, authentication, timeouts and response bounds where appropriate. Queries, mutations, variables, optional operation names and explicit schema introspection are supported on self-hosted installations. Future work includes subscriptions and schema-aware autocomplete.

## 8 — Postman benchmark: request workbench (implemented)
The authenticated Postman workspace audit identified a rich request editor, auth types, format-aware bodies, collection management, scripts, test execution, code snippets, and an optional stacked layout as the most important everyday workflows. Endpoint adds common explicit auth, bulk edit, tests, request notes, real request cancellation, duplicate requests, safe code generation, ordered bounded collection runs, and selectable layout. Keep Endpoint's restrained dark/light identity and blank workspace start; preserve private storage, outbound allowlists and public demo restrictions.

## 9 — Optional account security (implemented)
Authenticator-app TOTP and single-use recovery codes protect accounts without a paid dependency. Enrollment and disabling require password confirmation; rate limits, replay checks and session invalidation are enforced server-side.

## 10 — Workspace performance
Indexed collection and folder adjacency lists replace repeated scans during tree rendering, descendant traversal and Postman export. Build indexes in O(C + F + R) time and space; sibling lookup is average O(1) and traversal visits each visible entity once. Existing bounds, storage encryption, revision checks, and export redaction remain intact.

## Remaining parity milestones
- HTTP body modes: URL-encoded and multipart forms, streamed binary uploads; additional GraphQL schema exploration and subscriptions.
- Import: cURL, Postman environments, improved collection auth inheritance and safe metadata conversion.
- Testing: data-driven iterations and repeatable multi-request runs, richer test result exports, explicit pre-request/after-response scripts only in a resource-bounded, network-denying sandbox; never execute imported scripts automatically.
- Auth: OAuth 2.0 token flows, additional protocols and a secret vault; ensure credential boundaries across redirects.
- Protocols: WebSocket, gRPC (descriptor import/streaming), SSE and additional protocol support appropriate to a self-hosted client.
- Collaboration: workspace roles, share/export, versioned collection documentation, optional local mocks and monitored runs. Real network execution remains the default; mocks must be explicitly configured, never presented as live.
- UX: keyboard navigation, request tabs and history, saved response examples, console and request comparison, improved accessible and responsive controls.
