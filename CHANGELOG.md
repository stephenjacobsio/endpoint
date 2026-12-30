# Changelog

## Unreleased

## 0.7.0 — Workspaces and live demo (2026-12-29)
- Start every new account and workspace empty, retaining existing saved data; remove the persistent public demo notice from the workbench.
- Create, rename, switch and delete private named workspaces with separate collections, requests, environments, REST history, MCP configuration and protocol logs.
- Migrate existing account records into a default workspace without changing encrypted documents or saved revisions. Enforce per-account/per-workspace isolation and safe deletion.
- Support optional registration and separate accounts with durable PostgreSQL-backed sessions in the public demo.
- Use live, restricted JSONPlaceholder REST requests in the public demo. Upstream writes are non-persistent; outbound MCP connections are disabled in public demo mode, while real MCP remains available when self-hosted.
- Make `baseUrl` an ordinary environment variable; preserve legacy values and safe Postman imports.
- Add in-app documentation and account menu, including workspace controls.
- Simplify GitHub Flow and tag-triggered, verified multi-architecture Docker distribution; derive published build versions and OCI metadata from Git tags and support stable aliases and release candidates.
- Default app mapping to all host interfaces for trusted LAN access; keep PostgreSQL unexposed, preserve host filtering and document optional host-only mapping.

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
