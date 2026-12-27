# Changelog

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
