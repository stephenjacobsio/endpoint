# Changelog

## Unreleased
- Make baseUrl a regular environment variable; preserve legacy values and safe Postman imports.
- Use live, restricted JSONPlaceholder REST requests for the public demo, with non-persistent upstream mutations clearly identified.
- Simplify GitHub Flow and tag-triggered, verified multi-architecture distribution.
- Derive released build versions and OCI metadata from Git tags; support stable aliases and release candidates.

## 0.1.0 — Foundation
- Desktop-first REST and MCP application shell.
- Dark and light themes, local settings, and live health state.
- Single-owner setup and login, authenticated cookie sessions, password hashing, and mutation request protection.
- PostgreSQL 18 configuration, EF Core initial migration, and preference persistence.
- Docker Compose, single app image build, and GitHub Actions CI.
- No network request execution or remote MCP interaction yet.

## 0.2.0 — REST execution and Request Runner
- Actual HTTP request/response handling with query parameters, headers, body and timeout.
- Sequential bounded runner with live progress, status, timing statistics and cancellation.
- Authenticated endpoints; explicit private-destination allowlist, DNS-pinned connections, redirect refusal, rate and size limits.
- Controlled PostgreSQL-backed REST integration checks.

## 0.3.0 — REST editor and response inspection
- Renameable request tabs with per-request draft and response state.
- Lazy-loaded local Monaco editor with JSON diagnostics and syntax highlighting.
- Named environment variables and unresolved-variable validation.
- Safe response inspection modes, keyboard shortcuts, and p95 runner latency.

## 0.4.0 — Organization
- Saved owner-scoped collections, nested folders, requests and environments.
- Encrypted PostgreSQL workspace with explicit revisioned saves and conflict protection.
- Real bounded execution history with sensitive request/response data excluded.
- Selectable Postman v2 and OpenAPI 3 JSON import/export with conservative redaction.
- PostgreSQL restart, concurrent-save, history and interchange integration tests.

## 0.5.0 — MCP workspace
- Real Streamable HTTP sessions using the official ModelContextProtocol.Core SDK.
- Encrypted owner-scoped server configurations with revision conflict protection.
- Bounded discovery of capabilities, tool schemas, resources and prompts.
- Explicit confirmation before every tool call, safe JSON/text results, disconnect and idle expiration.
- Guarded outbound connection policy, bounded response streams and metadata-only protocol history.
- Controlled local MCP JSON/SSE fixture integration tests and persistence verification.

## 0.6.0 — Distribution
- Source-free, versioned Compose installation archive with PostgreSQL and persistent encryption-key volumes.
- Localhost-only service binding and explicit private destination configuration remain unchanged.
- Production image clean-install and container-recreation smoke tests in CI.
- Manual, reviewed multi-architecture Docker Hub release workflow; no automatic publication from pull requests.

## 0.6.1 (unreleased changes) — Simpler Compose
- App port mapping defaults to all host interfaces for trusted LAN access; PostgreSQL remains unexposed.
- Removed redundant Compose server URL configuration; the production image already sets it.
- Preserved health checks, restart policy, database/encryption key volumes, owner authentication, outbound policy and configurable host port.
- Add optional exact LAN host/IP configuration while retaining the host filter; documented LAN security implications and optional host-only mapping.
