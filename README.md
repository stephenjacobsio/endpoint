# Endpoint

A self-hosted developer workspace for REST APIs and MCP servers, built with .NET 10, React, TypeScript, Tailwind CSS, and PostgreSQL. This is Milestone 1: a polished, navigable application foundation with real service/database health, workspace preferences, and a single local owner account. REST requests and MCP server execution are not enabled yet.

## Run locally with Docker

Install Docker and Docker Compose, then:

```bash
git clone https://github.com/stephenjacobsio/endpoint.git
cd endpoint
cp .env.example .env
# Edit .env and set a strong unique POSTGRES_PASSWORD.
docker compose up --build -d
```

Open http://localhost:8080. The app binds to localhost; Postgres is internal to Compose. The first boot applies EF Core migrations automatically. Create your local owner account in the browser (at least a 12-character password). Use that account to sign in thereafter. No default credentials or additional registration are provided.

```bash
docker compose logs -f endpoint
docker compose down
```

Data and session-protection keys persist in named volumes. Do not use `docker compose down -v` unless you want to erase it.

## Develop

Requires .NET 10 SDK, Node.js 24 and PostgreSQL. Start the database with `docker compose up -d postgres`. Since Compose intentionally does not publish Postgres, for native backend development use a local PostgreSQL instance or temporarily override the database port binding on localhost.

```bash
# Set the connection to your local PostgreSQL instance.
export ConnectionStrings__DefaultConnection='Host=localhost;Database=endpoint;Username=endpoint;Password=YOUR_LOCAL_PASSWORD'
ASPNETCORE_URLS=http://localhost:5080 dotnet run --project src/Endpoint.Api
```

In another terminal:

```bash
cd src/Endpoint.Web
npm ci
npm run dev
```

Open the URL printed by Vite. Its dev proxy routes `/api` to the locally running backend. Run `npm run build` and `npm run test` for the frontend; `dotnet build Endpoint.slnx` for the backend.

## Security and status

This foundation is intended for a trusted, single-user local deployment. There are no external REST or MCP execution routes. Only one owner account is permitted per installation. Passwords are hashed server-side; session cookies are HttpOnly and mutation endpoints require same-origin JSON with a CSRF header. The localhost HTTP default permits non-Secure cookies only for local development; use HTTPS and review the security model before any network exposure. Outbound access controls, credential storage, and explicit tool-call confirmation must land before execution is enabled; see [ROADMAP.md](ROADMAP.md).

The MCP implementation will follow the [official C# SDK documentation](https://csharp.sdk.modelcontextprotocol.io/). No paid AI service is required. Container publishing is planned, not part of this milestone. The managed frontend-only demo never creates an owner or claims a real authenticated session.

MIT license.
