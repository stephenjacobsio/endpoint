# Endpoint

A self-hosted REST API and MCP developer workspace built with .NET 10, React, TypeScript, Tailwind CSS and PostgreSQL.

**Current features:** first-owner setup, opt-in multi-account registration and multiple isolated named workspaces, saved collections and nested folders, editable requests and environments, local Monaco editing, response inspection, Request Runner, redacted execution history, Postman/OpenAPI JSON import/export, and real MCP Streamable HTTP connections using the official C# SDK.

## Screenshots

**REST workspace** — live response from a controlled local example API.

![Endpoint REST workspace showing a successful HTTP response](docs/endpoint-workspace.jpg)

**Request Runner** — five requests, two seconds between calls, with live progress and latency statistics.

![Endpoint Request Runner with five successful responses](docs/endpoint-request-runner.jpg)

**MCP workspace** — a confirmed call against a controlled local Streamable HTTP server.

![Endpoint MCP workspace showing a real tool response](docs/endpoint-mcp.jpg)

## Run locally with Docker (no source checkout)

Install current Docker Desktop or Docker Engine 28.0+ with Docker Compose v2. Download the matching `endpoint-vX.Y.Z-compose.tar.gz` archive from [GitHub Releases](https://github.com/stephenjacobsio/endpoint/releases). Place the archive in its own installation directory and run these commands **from that directory**:

```bash
tar -xzf endpoint-vX.Y.Z-compose.tar.gz
cp .env.example .env
# Edit .env: set a long random URL-safe POSTGRES_PASSWORD; keep the supplied versioned ENDPOINT_IMAGE.
# For example, generate a password with: openssl rand -hex 24
docker compose pull
docker compose up -d
```

Open http://localhost:8080 and immediately create your owner account on a trusted network. PostgreSQL migrations run automatically. There is no default username or password.

The default port mapping is `8080:8080` (set `ENDPOINT_PORT` in `.env` to change the host port). PostgreSQL remains internal and has no published port.

For LAN access, add your server's actual IP address or hostname to the allowed hosts in `.env` (replace the examples, omit ports, and never use a wildcard):

```dotenv
ENDPOINT_ALLOWED_HOSTS=localhost;127.0.0.1;[::1];192.168.1.10;endpoint.home.arpa
```

Run `docker compose up -d` again and open Endpoint from a trusted LAN device, e.g. `http://192.168.1.10:8080`. Host filtering is separate from the outbound REST/MCP private-destination allowlist.

**Private network only:** restrict access to trusted devices using Docker-aware firewall rules or network ACLs, and protect first-run setup so another client cannot claim the owner account. Do not forward the app's port to the internet. Plain HTTP does not encrypt passwords or session traffic; use a secured network for sensitive data. For host-only access, change the app mapping to `"127.0.0.1:${ENDPOINT_PORT:-8080}:8080"` (use Docker Engine 28.0+ for that loopback restriction).

```bash
docker compose logs -f endpoint
docker compose down
```

Named volumes preserve PostgreSQL data and encryption/session keys across container recreation. Back up both volumes together; loss of keys can make saved drafts unreadable. Never use `docker compose down -v` unless you intend to erase your data.

To upgrade, keep your existing installation directory and `.env`, back up both volumes, review the release notes and replace `compose.yml` with the new archive version (preserve optional host-only mapping if desired). Update `ENDPOINT_IMAGE` in `.env` to the new versioned tag, then run `docker compose pull && docker compose up -d`. Do not change the database password or PostgreSQL major version on an existing volume without following the database's migration procedure.

### Build from source

The source tree retains the development Compose file:

```bash
git clone https://github.com/stephenjacobsio/endpoint.git
cd endpoint
cp .env.example .env
# Edit .env: set a long random URL-safe POSTGRES_PASSWORD.
docker compose up --build -d
```

Open http://localhost:8080, just as for the image-only install. See **Develop** below for native API and frontend development.

## REST requests and runner

Select a method and URL, configure parameters, headers and body, then click **Send** (Ctrl/Cmd + Enter). Edit the request name and switch tabs without losing the current draft. Use environment variables to substitute request values; unresolved variables are flagged before execution. Set `baseUrl` just like any other variable in the Variables table, then reference `{{baseUrl}}` in a request. Legacy base URL fields are converted without overriding an explicit variable. Monaco provides local syntax highlighting, formatting, find and JSON diagnostics without requiring a CDN; diagnostics are advisory so intentionally invalid API input can still be tested. Inspect the actual response in Pretty, Raw, Preview or Headers mode. Preview never executes response HTML or scripts. Click **Runner** (Ctrl/Cmd + Shift + Enter) to repeat an authorized request 1–50 times with a 1–60 second interval between completions. The runner is sequential, displays real results and min/mean/p95/max latency, and can be stopped. It has a 10-minute hard limit and stops on network errors or HTTP 429. Repeated write methods require explicit confirmation. From a collection’s menu select **Run collection** to select and reorder up to ten requests, execute each sequentially with a one-second pause, and inspect actual response and test outcomes. Selected write methods require explicit confirmation; the collection run stops on a transport error or rate limit and can be cancelled.

The request builder also includes bulk editing for parameters and headers, automatic content type for JSON/text/XML/HTML unless explicitly overridden, cancellation for an in-flight request, a choice of side-by-side or stacked panels, and **Ctrl/Cmd + S** to save your workspace. Duplicate a request from its collection menu. Select **No environment** to send without an environment.

**Auth** supports Bearer tokens, Basic authentication, and API keys in headers or query parameters on a self-hosted installation. Use variables for credentials. These settings are encrypted with the workspace, resolved at execution, omitted from exports, and unavailable on the public demo. Cancel stops local waiting and signals upstream cancellation; it does not undo a server operation. **Docs** stores private request notes. **Tests** verifies actual responses against status, elapsed time, header and body substring, or JSON Pointer equality assertions. Results display in the response Tests tab; no arbitrary JavaScript is executed. **Code** generates cURL, JavaScript Fetch, C# HttpClient, or Python Requests snippets. It defaults to placeholders for potentially sensitive values; explicitly opt in to include real values, review before sharing, and execute only against authorized APIs. Response body downloads save the displayed bounded text, not the original full binary stream.

Public destinations must resolve to permitted public addresses. To test a private or local service you own or are authorized to test, add exact host:port entries in `.env` and restart Compose, for example:

```dotenv
ENDPOINT_ALLOWED_PRIVATE_DESTINATIONS=api.home:8081,host.docker.internal:5000
```

Inside Docker, `localhost` refers to Endpoint's container, not the host machine. On Linux, configure a host-gateway mapping or a dedicated Docker network if needed. Do not expose a database or management service simply to make it reachable.

## GraphQL requests

In a request, choose **Body → GraphQL**. Enter the actual GraphQL endpoint URL. Write a query or mutation, optional JSON object variables, and an operation name when the document contains multiple operations. Endpoint sends a JSON HTTP POST envelope using the same authenticated HTTP transport, environment variables, timeouts and response limits as other requests. The query and variables have separate syntax-highlighted editors. Save the request to keep its GraphQL draft scoped to the current workspace.

Click **Inspect schema** to explicitly send an introspection query using the same URL and authorization. The actual response appears in the response inspector without changing your draft or running request assertions. GraphQL errors can accompany HTTP 200 responses; inspect the response data and errors. GraphQL subscriptions, automatic schema completion, and GraphQL-specific import/export are not supported. Sanitized exports omit GraphQL bodies because operation text may contain inline credentials. The public Render demo supports saving GraphQL configurations, but live GraphQL execution requires self-hosting.

## App settings

Open the gear icon in the top bar to change your color theme, request/response layout, and new-request timeout (1–30 seconds), then click **Save changes**. These non-sensitive preferences are stored per account and shared across your named workspaces; sign out and back in to retain them. Existing saved requests retain their own timeout. The quick theme and layout controls in the workbench save the corresponding preference immediately. **Reset defaults** restores dark theme, side-by-side panels and a 15-second default when saved.

Settings also lists keyboard shortcuts, your signed-in account, backend/database status and app version. Choose **Manage 2FA** under Account & security or use the avatar menu to configure an authenticator app and one-time recovery codes.

## Organize your workspace

Use the header workspace selector to switch between named workspaces. Create a new workspace using **+**, rename it with the pencil, or delete it with the trash icon. Save drafts before switching; unsaved changes require explicit discard confirmation. Collections, requests, environments, REST history and MCP servers, connections and logs are scoped to each workspace. All new accounts and workspaces start empty, with no example collections, requests, environments or MCP server configurations. Existing account data migrates into a **Default workspace** without losing saved drafts or history. Deleting a workspace permanently removes its records; keep at least one workspace. Each browser tab retains its selected workspace across reloads.


Create and rename collections, nested folders, request drafts and environments from the sidebar. Move requests between collections/folders. **Save** commits the complete workspace revision, including draft URL, body, headers, query parameters, private authentication configuration, notes, response tests and environment variables. Unsaved changes remain local to the current browser session. Conflicting saves from another tab are rejected instead of overwriting newer data; reload the saved workspace when you are ready to discard local changes.

The **History** view records completed Send and Runner attempts: timestamp, method, destination origin (scheme/host/port only), status and latency. Paths, query strings, bodies and header values are not stored. History keeps up to 100 recent entries from the last 30 days and can be cleared independently of the saved workspace.

**Import/export** supports bounded Postman v2 collections and OpenAPI 3 JSON. Review parsed candidates and select what to add; importing never executes a request or automatically saves it. Select collections, requests or environments to export. Exports omit environment values, recognized credential-bearing fields and uncertain text bodies. Postman imports retain safe literal base URLs, bounded numeric identifiers/pagination values and boolean flags; other variable values, including tokens and passwords, are omitted. Review every export before sharing because arbitrary request data may still contain sensitive information. Remote references, scripts, authentication settings and unsupported operations are not fetched or executed. Private request notes, test expectations and auth configuration are not transferred by sanitized interchange.

## MCP workspace

Open **MCP** and create a named HTTP or HTTPS Streamable HTTP server configuration. Optional custom headers (such as Authorization) are saved with the configuration, then select **Save** and **Connect**. Server configurations start empty. For a real private server, configure its address and the exact private-destination allowlist entry.

Inspect negotiated capabilities, discovered tools and their JSON input schemas, resources and prompts. Enter tool arguments and explicitly review and confirm each tool call. Resource reads and prompt retrieval are separate explicit actions; Endpoint never follows resource URIs as HTTP links, executes returned content, or submits prompts to an AI model. Responses are displayed as untrusted JSON/text. Protocol history stores operation labels, status and timings only.

Connections are limited to three, expire after 15 minutes of inactivity, and close on disconnect, configuration changes or sign-out. Discovery, arguments, responses and operations are bounded. MCP uses Streamable HTTP (including server-sent event responses), not stdio or legacy standalone SSE connections. OAuth discovery, sampling and server-initiated callbacks are not enabled. Only connect to servers you trust and are authorized to use.

## Architecture

A React/TypeScript/Vite frontend uses same-origin ASP.NET Core endpoints. EF Core persists accounts, workspace documents, preferences and redacted history in PostgreSQL. The API handles controlled REST execution and MCP through the official SDK. The production Docker image includes the compiled frontend; local development uses independent API and Vite processes.

## Develop

Requires the .NET 10 SDK, Node.js 24 and a reachable PostgreSQL database. The Compose database is internal to the stack and does not expose a host port. For direct development, use an existing local PostgreSQL instance or start a separate loopback-only development database:

```bash
export POSTGRES_PASSWORD='your-local-db-password'
docker run -d --name endpoint-dev-db \
  -e POSTGRES_DB=endpoint -e POSTGRES_USER=endpoint -e POSTGRES_PASSWORD \
  -p 127.0.0.1:5432:5432 -v endpoint-dev-data:/var/lib/postgresql postgres:18-alpine
```

Clone the repository and run the API from the repository root. Native PostgreSQL is also supported: create an endpoint role/database and set the same connection string. EF Core applies migrations at API startup. For an existing installation, back up PostgreSQL and the data-protection key volume before upgrading.

From the repository root, start the API:

```bash
export ConnectionStrings__DefaultConnection="Host=localhost;Database=endpoint;Username=endpoint;Password=$POSTGRES_PASSWORD"
export Endpoint__AllowedPrivateDestinations='localhost:5000'
ASPNETCORE_URLS=http://localhost:5080 dotnet run --project src/Endpoint.Api
```

In a separate terminal, start the frontend:

```bash
cd src/Endpoint.Web
npm ci
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` to http://localhost:5080. When finished, stop the development database with `docker stop endpoint-dev-db`; restart it later with `docker start endpoint-dev-db`.

Build and test from the repository root:

```bash
dotnet restore Endpoint.slnx
dotnet build Endpoint.slnx
cd src/Endpoint.Web
npm run build
npm run test
```

Run `python3 .github/scripts/test_release.py` from the root for release logic tests. The CI backend step in `.github/workflows/ci.yml` runs the integration suite against real PostgreSQL and local fixtures; `ENDPOINT_IMAGE=endpoint:ci node tests/compose-smoke.mjs` verifies a locally built container (build it first with `docker build -t endpoint:ci .`).

CI checks auth, real REST execution, organization and official MCP SDK operations against PostgreSQL and controlled local HTTP/Streamable HTTP fixtures, including conflicting revisions, invalid relationships, redaction and API restart persistence. It also builds the production image and runs an image-only clean-install test in a separate directory, including owner/workspace/key persistence after recreating containers.

## Release maintainers

Endpoint follows GitHub Flow: short-lived `feature/*`, `fix/*` and `chore/*` branches merge into `main` via CI-validated pull requests. Use [Conventional Commits](CONTRIBUTING.md). Git tags are the release version source; pushes to main validate only, without publishing. Release only when explicitly requested: see [RELEASING.md](RELEASING.md) for agent-assisted and manual tagging, SemVer, Docker Hub images, prerequisites, and retry/rollback procedures.

## Public portfolio demo

For a free Render service backed by a separate PostgreSQL database, use the restricted [public demo deployment guide](docs/render-demo.md). It offers login/signup and persisted isolated workspaces with real JSONPlaceholder REST requests; MCP configurations can be edited, but live MCP connections are disabled on the public site. JSONPlaceholder simulates writes upstream without persisting them. Arbitrary outbound destinations are blocked.

## Security and status

Endpoint’s unrestricted self-hosted mode is for your trusted host or private LAN; do not expose it publicly. Additional private accounts may be enabled with `ENDPOINT_ALLOW_REGISTRATION=true`, preserving existing owner records and data. Each account has separate workspace, history, preferences and MCP configuration. Public demo mode restricts external execution. Authentication uses hashed passwords and HttpOnly cookies. Plain HTTP is unsuitable for untrusted networks; use an appropriately secured network or HTTPS deployment for sensitive traffic. Mutation requests require same-origin JSON and a CSRF marker.

REST execution checks DNS answers and connects only to an approved address; private destinations require an explicit allowlist, and reserved/link-local/metadata addresses are blocked. Redirects are returned without being followed. Timeouts, request/response size caps, rate limits and sensitive response-header redaction are enforced. Saved workspace drafts, variables and MCP server configurations (including custom header values) are encrypted in PostgreSQL using ASP.NET Data Protection. Protect access to both the database and the persistent key volume (keys themselves rely on local filesystem/volume permissions). Live REST/MCP response bodies, tool arguments and runner payloads remain in memory and are not stored in history. MCP protocol history retains at most 100 metadata-only entries from the last 30 days. Do not enter credentials in a URL or share sensitive responses or exports. Only test systems you are authorized to use.

MCP uses the [official MCP C# SDK](https://csharp.sdk.modelcontextprotocol.io/). See [ROADMAP.md](ROADMAP.md) for distribution and future GraphQL enhancements.

MIT license.

### Optional two-factor authentication
Open your avatar menu and select **Two-factor authentication**. Confirm your current password, add the setup key manually to any standard time-based authenticator app (6 digits, 30 seconds), and confirm with a current code. Save the ten recovery codes in a secure location; each is single-use and shown only once. On subsequent sign-ins, supply your password and a fresh authenticator code or recovery code. Turning two-factor authentication off requires the password and a valid factor. Enabling or disabling protection invalidates existing sessions. Account-level limits protect against repeated code guessing; codes cannot be replayed. No paid service is required.

Keep your authenticator, recovery codes, PostgreSQL backups and Endpoint data-protection key ring secure. The TOTP seed is protected using ASP.NET Data Protection and recovery codes are stored only as hashes. Preserve the key ring when restoring an installation. Do not run a pre-2FA application version against an MFA-enabled database: older code cannot enforce the second factor. Use a compatible release or a verified backup if rollback is necessary.
