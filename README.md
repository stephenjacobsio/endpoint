# Endpoint

A self-hosted REST API and MCP developer workspace built with .NET 10, React, TypeScript, Tailwind CSS and PostgreSQL.

**Current features:** single-owner account, REST requests, editable query parameters and headers, JSON/text bodies, response inspection, and a bounded Request Runner. MCP navigation is present; MCP connections and tools are not implemented yet.

## Screenshots

**REST workspace** — live response from a controlled local example API.

![Endpoint REST workspace showing a successful HTTP response](docs/endpoint-workspace.jpg)

**Request Runner** — five requests, two seconds between calls, with live progress and latency statistics.

![Endpoint Request Runner with five successful responses](docs/endpoint-request-runner.jpg)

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

Data and session keys persist in named volumes. Do not use `docker compose down -v` unless you intend to erase them. Image-only Compose installation from Docker Hub is planned for release; these commands build from source.

## REST requests and runner

Select a method and URL, configure parameters, headers and body, then click **Send**. Inspect the actual response and elapsed time. Click **Runner** to repeat an authorized request 1–50 times with a 1–60 second interval between completions. The runner is sequential, displays real results and latency statistics, and can be stopped. It has a 10-minute hard limit and stops on network errors or HTTP 429. Repeated write methods require explicit confirmation.

Public destinations must resolve to permitted public addresses. To test a private or local service you own or are authorized to test, add exact host:port entries in `.env` and restart Compose, for example:

```dotenv
ENDPOINT_ALLOWED_PRIVATE_DESTINATIONS=api.home:8081,host.docker.internal:5000
```

Inside Docker, `localhost` refers to Endpoint's container, not the host machine. On Linux, configure a host-gateway mapping or a dedicated Docker network if needed. Do not expose a database or management service simply to make it reachable.

## Develop

Requires .NET 10 SDK, Node.js 24 and a local PostgreSQL instance. For the API:

```bash
export ConnectionStrings__DefaultConnection='Host=localhost;Database=endpoint;Username=endpoint;Password=YOUR_LOCAL_PASSWORD'
export Endpoint__AllowedPrivateDestinations='localhost:5000'
ASPNETCORE_URLS=http://localhost:5080 dotnet run --project src/Endpoint.Api
```

In another terminal:

```bash
cd src/Endpoint.Web
npm ci
npm run dev
```

Vite proxies `/api` to the local backend. Build and test:

```bash
dotnet build Endpoint.slnx
cd src/Endpoint.Web
npm run build
npm run test
```

CI additionally checks auth and real REST execution against PostgreSQL and a controlled local HTTP fixture.

## Security and status

Endpoint is a trusted single-owner local app; do not expose it publicly. Authentication uses hashed passwords and HttpOnly cookies. Mutation requests require same-origin JSON and a CSRF marker.

REST execution checks DNS answers and connects only to an approved address; private destinations require an explicit allowlist, and reserved/link-local/metadata addresses are blocked. Redirects are returned without being followed. Timeouts, request/response size caps, rate limits and sensitive response-header redaction are enforced. Requests and recent runner results are in memory, not persisted or logged. Do not enter credentials in a URL or share a sensitive response. Only test systems you are authorized to use.

See [ROADMAP.md](ROADMAP.md) for upcoming work, including the [official MCP C# SDK](https://csharp.sdk.modelcontextprotocol.io/) integration.

MIT license.
