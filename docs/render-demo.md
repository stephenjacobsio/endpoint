# Public Render portfolio demo

Deploy this only using a **separate empty PostgreSQL database** (e.g. a free Neon project). Never reuse an actual personal Endpoint database or keys. The service is designed for low-traffic demonstration, not production tenancy. It supports sign-up and login, persisted per-account workspaces, preferences, history and MCP configurations. REST and MCP operations are intentionally simulated in-process, including repeat runs, not proxied to public/private networks. The example API lives at `https://api.example.test/api/shops` and the sample MCP server at `https://api.example.test/mcp`. Visitors cannot execute external requests.

After the implementation PR is merged and CI passes, configure the Render Docker web service manually on a free instance in the same region as Neon. Render deploys the Dockerfile and automatically discovers port 8080, with health check `/api/health`. Set these environment variables privately in Render (never commit them):

- `Endpoint__PublicDemo=true` (mandatory; enables registration, bounded demo accounts, simulated network operations, HTTPS-only cookies, and PostgreSQL-persisted Data Protection keys).
- `ConnectionStrings__DefaultConnection=Host=YOUR_NEON_HOST;Database=YOUR_DB;Username=YOUR_USER;Password=YOUR_PASSWORD;SSL Mode=Require` (use the direct connection host and real credentials; keep SSL enabled).
- `AllowedHosts=YOUR-SERVICE.onrender.com` (exact service host; no wildcard).
- `PORT=8080`.

The provided render.yaml is an optional manual-deploy Blueprint for these settings. No database or paid plan is provisioned by it; choose the already-created demo database. Deploy only after reviewing a merged commit; no release workflow changes production automatically.

Render's free filesystem is ephemeral. The demo stores data-protection keys in the demo database, not a paid persistent disk. The normal self-host app uses the existing named key volume. Keep PostgreSQL access restricted and backups private. Since the demo keys are stored in the database, this protects against casual copying of ciphertext but not a database administrator; visitors must use throwaway credentials and never enter real API keys. Signup is capped at 100 users, mutation request sizes, auth/REST/MCP rates and workspace aggregate sizes are bounded. The demo is not a public proxy, and no real account recovery or production-grade identity verification is provided.

Smoke test: visit via HTTPS, create two test accounts, verify each sees independent workspace and preferences, try the sample REST call and MCP connection, confirm changed destination is rejected, then redeploy and log in again to verify persistence. Free instances may sleep; cold starts can be slow.

For real REST/MCP execute locally using the documented Docker Compose or development setup. Do not expose the unrestricted self-hosted application on a public network.
