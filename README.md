# Endpoint

A self-hosted REST API and MCP developer workspace built with .NET 10, React, TypeScript, Tailwind CSS and PostgreSQL.

**Current features:** single-owner account, saved collections and nested folders, editable requests and environments, local Monaco editing, response inspection, Request Runner, redacted execution history, Postman/OpenAPI JSON import/export, and real MCP Streamable HTTP connections using the official C# SDK.

## Screenshots

**REST workspace** — live response from a controlled local example API.

![Endpoint REST workspace showing a successful HTTP response](docs/endpoint-workspace.jpg)

**Request Runner** — five requests, two seconds between calls, with live progress and latency statistics.

![Endpoint Request Runner with five successful responses](docs/endpoint-request-runner.jpg)

**MCP workspace** — a confirmed call against a controlled local Streamable HTTP server.

![Endpoint MCP workspace showing a real tool response](docs/endpoint-mcp.jpg)

## Run locally with Docker

Install Docker and Docker Compose, then:

```bash
git clone https://github.com/stephenjacobsio/endpoint.git
cd endpoint
cp .env.example .env
# Set a strong unique POSTGRES_PASSWORD in .env.
docker compose up --build -d
```

Open http://localhost:8080 and set up your owner account. PostgreSQL migrations run automatically. The app binds to localhost and the database is not exposed publicly.

```bash
docker compose logs -f endpoint
docker compose down
```

Workspace data, history and encryption/session keys persist in named volumes. Back up both volumes together; loss of the key volume can make saved drafts unreadable. Do not use `docker compose down -v` unless you intend to erase them. Image-only Compose installation from Docker Hub is planned for release; these commands build from source.

## REST requests and runner

Select a method and URL, configure parameters, headers and body, then click **Send** (Ctrl/Cmd + Enter). Edit the request name and switch tabs without losing the current draft. Use environment variables to substitute request values; unresolved variables are flagged before execution. Monaco provides local syntax highlighting, formatting, find and JSON diagnostics without requiring a CDN; diagnostics are advisory so intentionally invalid API input can still be tested. Inspect the actual response in Pretty, Raw, Preview or Headers mode. Preview never executes response HTML or scripts. Click **Runner** (Ctrl/Cmd + Shift + Enter) to repeat an authorized request 1–50 times with a 1–60 second interval between completions. The runner is sequential, displays real results and min/mean/p95/max latency, and can be stopped. It has a 10-minute hard limit and stops on network errors or HTTP 429. Repeated write methods require explicit confirmation.

Public destinations must resolve to permitted public addresses. To test a private or local service you own or are authorized to test, add exact host:port entries in `.env` and restart Compose, for example:

```dotenv
ENDPOINT_ALLOWED_PRIVATE_DESTINATIONS=api.home:8081,host.docker.internal:5000
```

Inside Docker, `localhost` refers to Endpoint's container, not the host machine. On Linux, configure a host-gateway mapping or a dedicated Docker network if needed. Do not expose a database or management service simply to make it reachable.

## Organize your workspace

Create and rename collections, nested folders, request drafts and environments from the sidebar. Move requests between collections/folders. **Save** commits the complete workspace revision, including draft URL, body, headers, query parameters and environment variables. Unsaved changes remain local to the current browser session. Conflicting saves from another tab are rejected instead of overwriting newer data; reload the saved workspace when you are ready to discard local changes.

The **History** view records completed Send and Runner attempts: timestamp, method, destination origin (scheme/host/port only), status and latency. Paths, query strings, bodies and header values are not stored. History keeps up to 100 recent entries from the last 30 days and can be cleared independently of the saved workspace.

**Import/export** supports bounded Postman v2 collections and OpenAPI 3 JSON. Review parsed candidates and select what to add; importing never executes a request or automatically saves it. Select collections, requests or environments to export. Exports omit environment values, recognized credential-bearing fields and uncertain text bodies. Review every export before sharing because arbitrary request data may still contain sensitive information. Remote references, scripts, authentication settings and unsupported operations are not fetched or executed.

## MCP workspace

Open **MCP** and create a named HTTP or HTTPS Streamable HTTP server configuration. Optional custom headers (such as Authorization) are saved with the configuration, then select **Save** and **Connect**. The sample Local MCP Demo address is only a draft; it requires a running local server and an explicit private-destination allowlist entry.

Inspect negotiated capabilities, discovered tools and their JSON input schemas, resources and prompts. Enter tool arguments and explicitly review and confirm each tool call. Resource reads and prompt retrieval are separate explicit actions; Endpoint never follows resource URIs as HTTP links, executes returned content, or submits prompts to an AI model. Responses are displayed as untrusted JSON/text. Protocol history stores operation labels, status and timings only.

Connections are limited to three, expire after 15 minutes of inactivity, and close on disconnect, configuration changes or sign-out. Discovery, arguments, responses and operations are bounded. MCP uses Streamable HTTP (including server-sent event responses), not stdio or legacy standalone SSE connections. OAuth discovery, sampling and server-initiated callbacks are not enabled. Only connect to servers you trust and are authorized to use.

## Develop

Requires the .NET 10 SDK, Node.js 24 and a reachable PostgreSQL database. The Compose database is internal to the stack and does not expose a host port. For direct development, use an existing local PostgreSQL instance or start a separate loopback-only development database:

```bash
export POSTGRES_PASSWORD='your-local-db-password'
docker run -d --name endpoint-dev-db \
  -e POSTGRES_DB=endpoint -e POSTGRES_USER=endpoint -e POSTGRES_PASSWORD \
  -p 127.0.0.1:5432:5432 -v endpoint-dev-data:/var/lib/postgresql postgres:18-alpine
```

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
dotnet build Endpoint.slnx
cd src/Endpoint.Web
npm run build
npm run test
```

CI checks auth, real REST execution, organization and official MCP SDK operations against PostgreSQL and controlled local HTTP/Streamable HTTP fixtures, including conflicting revisions, invalid relationships, redaction and API restart persistence.

## Security and status

Endpoint is a trusted single-owner local app; do not expose it publicly. Authentication uses hashed passwords and HttpOnly cookies. Mutation requests require same-origin JSON and a CSRF marker.

REST execution checks DNS answers and connects only to an approved address; private destinations require an explicit allowlist, and reserved/link-local/metadata addresses are blocked. Redirects are returned without being followed. Timeouts, request/response size caps, rate limits and sensitive response-header redaction are enforced. Saved workspace drafts, variables and MCP server configurations (including custom header values) are encrypted in PostgreSQL using ASP.NET Data Protection. Protect access to both the database and the persistent key volume (keys themselves rely on local filesystem/volume permissions). Live REST/MCP response bodies, tool arguments and runner payloads remain in memory and are not stored in history. MCP protocol history retains at most 100 metadata-only entries from the last 30 days. Do not enter credentials in a URL or share sensitive responses or exports. Only test systems you are authorized to use.

MCP uses the [official MCP C# SDK](https://csharp.sdk.modelcontextprotocol.io/). See [ROADMAP.md](ROADMAP.md) for upcoming distribution and GraphQL work.

MIT license.
