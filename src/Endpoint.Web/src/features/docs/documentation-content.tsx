import { BookOpen, Braces, Globe2, Layers3, ListTree, Play, ArrowDownUp, Server, Settings2, ShieldCheck } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface DocumentationSection {
  id: string
  title: string
  label: string
  description: string
  icon: LucideIcon
  content: ReactNode
}
const repository = 'https://github.com/stephenjacobsio/endpoint'
const jsonPlaceholder = 'https://jsonplaceholder.typicode.com'

function Note({ children }: { children: ReactNode }) {
  return <aside className="docs-note"><ShieldCheck size={18} aria-hidden="true" /><div>{children}</div></aside>
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children} ↗</a>
}

function CodeBlock({ children }: { children: string }) {
  return <pre className="docs-code"><code>{children}</code></pre>
}

export function getDocumentationSections(publicDemo: boolean): DocumentationSection[] { return [
  {
    id: 'start', title: 'Getting started', label: '01 / START HERE', icon: BookOpen,
    description: 'Send a real HTTP request, organize your work, and build a reusable API workspace.',
    content: <>
      <div className="docs-card">
        <h3>Send your first request</h3>
        <ol>
          <li>Sign in or create an account if registration is available.</li>
          <li>Choose <strong>REST</strong>. Select <strong>New collection</strong> in Collections if needed, then create a <strong>New request</strong>.</li>
          <li>Choose the HTTP method and enter the actual API URL you want to call. New request drafts are intentionally empty.</li>
        </ol>
        <p>Click <strong>Send</strong>. The Response panel shows the actual HTTP status, elapsed time, and response data. Click <strong>Save</strong> to keep your workspace.</p>
      </div>
      <div className="docs-card">
        <h3>Manage multiple workspaces</h3>
        <p>Use the workspace selector in the header to separate projects, clients or experiments. Create a new workspace with the plus button, rename the selected workspace with the pencil, and delete it with the trash icon. Every new account and workspace starts empty, without preloaded examples. Existing saved data remains unchanged.</p>
        <p>Save changes before switching. Each workspace has its own saved requests, environments, history and MCP configuration; switching never copies records. Deleting a workspace permanently removes its records. At least one workspace must remain.</p>
      </div>
      <div className="docs-card">
        <h3>Protect your account with two-factor authentication</h3>
        <p>Open your avatar menu and select <strong>Two-factor authentication</strong>. Confirm your password, enter the setup key in your preferred authenticator app (time-based, six digits and 30 seconds), then confirm with a current code. Save your ten single-use recovery codes somewhere secure before closing the dialog.</p>
        <p>When signing in, enter your password and a fresh authenticator or recovery code. Disabling protection requires both your password and a valid factor. Changing protection signs out other sessions. No paid authentication provider is required.</p>
      </div>
      <h3>REST and MCP in every workspace</h3>
      <div className="docs-card-grid">
        <div className="docs-card"><Globe2 size={20} /><h4>REST</h4><p>Build, save, run and inspect HTTP requests.</p></div>
        <div className="docs-card"><Braces size={20} /><h4>MCP</h4><p>Manage Streamable HTTP server configurations and, when self-hosted, explore tools, resources and prompts.</p></div>
      </div>
      {publicDemo && <Note><strong>Public demo:</strong> Real REST execution is limited to supported HTTPS destinations and routes on <ExternalLink href={jsonPlaceholder}>JSONPlaceholder</ExternalLink>. Its POST, PUT, PATCH and DELETE operations do not persist changes upstream. MCP configuration can be explored, but outbound MCP operations are unavailable. Self-host Endpoint to use authorized APIs and MCP servers. Never enter confidential data in a public demo.</Note>}
    </>
  },
  {
    id: 'app-settings', title: 'App settings', label: 'PREFERENCES / ACCOUNT', icon: Settings2,
    description: 'Customize Endpoint once and carry your preferences across your workspaces.',
    content: <>
      <div className="docs-card">
        <h3>Appearance and request defaults</h3>
        <p>Open the gear icon in the top bar. Choose a light or dark theme, arrange the request and response panes side by side or stacked, and set the default timeout for newly created requests (1–30 seconds).</p>
        <p>Choose <strong>Save changes</strong> to save these settings to your account. A change to the default timeout never alters existing requests. Use Reset defaults followed by Save changes to return to the original preferences.</p>
      </div>
      <div className="docs-card">
        <h3>A few useful shortcuts</h3>
        <p>Ctrl/Cmd+Enter sends a request. Ctrl/Cmd+Shift+Enter opens the request runner. Ctrl/Cmd+S saves the workspace. Settings also shows account identity, service version and current connection status.</p>
        <p>Choose Manage 2FA under Account & security to configure two-factor authentication. The same security screen is available from the avatar menu in the top-right corner.</p>
      </div>
    </>
  },
  {
    id: 'rest', title: 'REST requests', label: '02 / HTTP WORKSPACE', icon: Globe2,
    description: 'Configure requests, send them to authorized APIs, and inspect the actual response.',
    content: <>
      <h3>Request configuration</h3>
      <dl className="docs-definition">
        <dt>Method and URL</dt><dd>Select GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS, then enter an absolute HTTP(S) URL or a URL containing variables.</dd>
        <dt>Params</dt><dd>Click Add to create key/value pairs or use Bulk edit to paste several lines. Selected checkboxes enable parameters that are appended to the resolved URL.</dd>
        <dt>Headers</dt><dd>Enter enabled header names and values. Set Content-Type to application/json for JSON payloads.</dd>
        <dt>Body</dt><dd>Choose JSON, Text, XML or HTML syntax. The editor highlights and formats supported content. GET and HEAD requests omit their body.</dd>
        <dt>Auth</dt><dd>On a trusted self-hosted installation, choose Bearer, Basic or API key authentication. Reference environment variables for credentials. Auth settings are encrypted when saved and omitted from exports; public demo authentication is disabled.</dd>
        <dt>Tests</dt><dd>Configure status, elapsed time, header, body and JSON value assertions; read results from the response Tests tab. Run ordered requests and their tests from a collection’s menu.</dd>
        <dt>Docs and Code</dt><dd>Store request notes and generate cURL, JavaScript, C# or Python code. Snippets use placeholders until you opt in to actual values; review before sharing.</dd>
        <dt>Settings</dt><dd>Set Request timeout (seconds) between 1 and 30. Redirects are not followed automatically.</dd>
      </dl>
      <h3>Send a request with a body</h3>
      <p>Select the method and body format required by the target API. Enter the actual payload defined by the service, and review the content type and optional auth before sending. Endpoint never preloads a sample request or fabricates a response.</p>
      <h3>GraphQL queries and mutations</h3>
      <p>Choose GraphQL in the Body syntax selector. Enter your actual GraphQL endpoint URL, then write a query or mutation, JSON variables (optional, must be an object), and operation name if needed. Endpoint uses HTTP POST and the JSON GraphQL envelope. Configure authorization in request headers or the Auth tab and save the request in your collection.</p>
      <p>Inspect schema sends an explicit introspection query, without replacing the draft or running its assertions. Its results appear in the normal response viewer. Some servers disable introspection, which is reported as their actual response. A GraphQL response can contain errors alongside data even with HTTP 200. Subscriptions and automatic schema completion are not supported. Live execution is self-hosted only; public demo users can configure drafts. GraphQL bodies are omitted from exports to avoid leaking inline secrets.</p>
      <h3>Read your response</h3>
      <p><strong>Pretty</strong> displays formatted data; <strong>Raw</strong> shows the response text; <strong>Preview</strong> presents supported data without executing HTML or scripts; <strong>Headers</strong> lists response headers. Status, timing, size and errors help diagnose the request. Copy or download the bounded response text. Use the layout button to stack the request and response panels or place them side by side. Cancel stops local waiting; it does not undo an operation on the server.</p>
      <div className="docs-shortcut"><span>Send request</span><kbd>Ctrl / Cmd + Enter</kbd></div>
      <div className="docs-shortcut"><span>Save workspace</span><kbd>Ctrl / Cmd + S</kbd></div>
    </>
  },
  {
    id: 'variables', title: 'Variables & environments', label: '03 / REUSABLE CONFIGURATION', icon: ListTree,
    description: 'Keep a request portable by moving changeable values into an environment.',
    content: <>
      <div className="docs-card"><h3>Set up an environment</h3>
        <ol>
          <li>Select <strong>Environments</strong> in the left navigation.</li>
          <li>Choose <strong>New</strong>, give your environment a name, and select it.</li>
          <li>In <strong>Variables</strong>, click <strong>Add</strong> and enter a name and value. Define <code>baseUrl</code> like any other variable.</li>
        </ol>
        <p>Use your configured variable names in double braces to compose the actual request URL. No environment values are added automatically.</p>
        <p>Choose the environment from the selector at the top of REST workspace. The resolved URL below the request address lets you check the destination before sending. Click <strong>Save</strong>.</p>
      </div>
      <h3>Where variables work</h3>
      <p>Use <code>{'{{variableName}}'}</code> in URLs, query parameters, enabled headers and bodies. Missing or unresolved variables are flagged before execution. Use absolute URLs if you do not need an environment.</p>
      <Note>{publicDemo ? "Do not enter confidential API tokens in the public demo." : "Saved workspace drafts and variable values are encrypted at rest; still protect access to the database, persistent keys and trusted network."}</Note>
    </>
  },
  {
    id: 'collections', title: 'Collections & history', label: '04 / ORGANIZATION', icon: Layers3,
    description: 'Keep related requests together without losing your current drafts.',
    content: <>
      <h3>Organize your requests</h3>
      <ol><li>Open <strong>Collections</strong> in the left navigation and click <strong>New collection</strong>.</li>
        <li>Open a collection's action menu (…) to create a <strong>New folder</strong> or <strong>New request</strong>.</li>
        <li>Use a request's (…) menu to <strong>Rename</strong>, <strong>Move to…</strong> or <strong>Delete</strong>. Search requests by name, method or address.</li>
      </ol>
      <div className="docs-card"><h3>Save versus Reload</h3><p>Save commits your workspace revision, including collections, folders, request data and environments. Edits remain unsaved until you choose Save. If another tab saved a newer revision, Endpoint reports a conflict rather than overwriting it. Reload discards local edits after confirmation when necessary.</p></div>
      <h3>Review request history</h3><p>Open <strong>History</strong> to review completed Send and Runner attempts. History records method, destination origin, status, time and latency, not request paths, bodies, query strings or header values. Up to 100 recent entries from the past 30 days are retained; you can clear history independently.</p>
    </>
  },
  {
    id: 'runner', title: 'Request Runner', label: '05 / REPEAT REQUESTS', icon: Play,
    description: 'Run a single authorized request repeatedly and inspect real timing statistics.',
    content: <>
      <div className="docs-card"><h3>Start a run</h3><ol><li>Configure a request and verify it with Send.</li><li>Click <strong>Runner</strong> beneath the address.</li><li>Choose <strong>Iterations</strong> (1–50) and <strong>Interval (seconds)</strong> (1–60). Choose a count and interval appropriate to the service you are authorized to test.</li><li>Review the target address, then choose <strong>Start run</strong>.</li></ol></div>
      <h3>Understand the results</h3><p>Requests run sequentially with the selected interval between completions. The runner displays completed, succeeded and failed counts and average, minimum, p95 and maximum latency. Use <strong>Stop run</strong> to cancel.</p>
      <Note>A 10-minute server limit applies; the runner stops on network errors or HTTP 429. Repeating write methods requires explicit confirmation because requests may create, modify or delete data multiple times. Never use it to load-test services without authorization.</Note>
      <div className="docs-shortcut"><span>Open runner</span><kbd>Ctrl / Cmd + Shift + Enter</kbd></div>
    </>
  },
  {
    id: 'import', title: 'Import & export', label: '06 / PORTABILITY', icon: ArrowDownUp,
    description: 'Bring existing Postman collections and OpenAPI definitions into Endpoint or share a sanitized selection.',
    content: <>
      <h3>Import a Postman v2.1 collection</h3>
      <ol><li>In Postman, export your collection as Collection v2.1 JSON.</li><li>In Endpoint, choose <strong>Import / export</strong> → <strong>Import</strong> → <strong>Postman collection (JSON)</strong>.</li><li>Choose the JSON file or paste its content. Click <strong>Preview import</strong>.</li><li>Read any Notes, select the requests, collections and environments you want, then choose <strong>Add selected (unsaved)</strong>.</li><li>Inspect the imported URLs, variables, body and headers before clicking <strong>Save</strong>.</li></ol>
      <p>OpenAPI 3 JSON is supported through the same preview and selection process. Inputs are limited to 512 KiB. Neither import format runs requests, scripts or remote references.</p>
      <h3>Export collections or requests</h3><p>Choose <strong>Import / export</strong> → <strong>Export</strong>. Pick the format and at least one collection or request, optionally select environments, then choose <strong>Download selected sanitized JSON</strong>.</p>
      <Note>Recognized credentials are redacted during interchange, while safe scalar values and URLs may be retained on import. Dedicated auth settings and scripts are not executed. Export strips environment values and recognized sensitive data, but arbitrary user content can still contain secrets; inspect the output before sharing.</Note>
    </>
  },
  {
    id: 'mcp', title: 'MCP servers', label: '07 / STREAMABLE HTTP', icon: Braces,
    description: 'Connect to authorized Model Context Protocol servers from your private self-hosted workspace.',
    content: <>
      {publicDemo && <Note>Public demo users can review and save non-sensitive server configurations, but cannot connect to external MCP servers or execute MCP calls.</Note>}
      <h3>Configure a real server</h3>
      <ol><li>Start an MCP server you own or are authorized to use that supports Streamable HTTP.</li><li>Select <strong>MCP</strong> and <strong>New server</strong>.</li><li>Enter a name and the server's actual HTTP(S) endpoint. Add needed headers only on a trusted private installation.</li><li>Allowlist the exact destination hostname and port on your self-hosted instance if the service is private, then restart Endpoint.</li><li>Choose <strong>Save servers</strong> and <strong>Connect</strong>.</li></ol>
      <h3>Inspect and interact</h3><p>Discovery shows the negotiated capabilities, tools and JSON input schemas, resources and prompts. Tool calls require explicit confirmation; resource reads and prompt retrieval are separate actions. Returned data is untrusted and never executed or submitted to an AI model.</p>
      <h3>Supported transport and limits</h3><p>Streamable HTTP, including server-sent event responses, is supported. stdio, legacy standalone SSE and OAuth discovery are not enabled. Up to three connections are allowed; inactive connections expire after 15 minutes. Disconnect when finished.</p>
      <p>See the <ExternalLink href={repository + '#mcp-workspace'}>MCP configuration guide</ExternalLink> for more details.</p>
    </>
  },
  {
    id: 'self-host', title: 'Self-host with Docker', label: '08 / INSTALLATION', icon: Server,
    description: 'Run Endpoint and PostgreSQL on your own trusted computer without building the source.',
    content: <>
      <h3>Install from a release</h3>
      <p>Install Docker Desktop or Docker Engine 28.0+ with Docker Compose v2. Download the versioned Compose archive from <ExternalLink href={repository + '/releases'}>GitHub Releases</ExternalLink>, place it in a dedicated installation directory and extract it there (replace X.Y.Z with the release version).</p>
      <CodeBlock>{'tar -xzf endpoint-vX.Y.Z-compose.tar.gz\ncp .env.example .env\n# Edit .env and set a strong POSTGRES_PASSWORD\ndocker compose pull\ndocker compose up -d'}</CodeBlock>
      <p>Open <code>http://localhost:8080</code> and create your owner account immediately. There is no default password. PostgreSQL remains private inside the Compose stack and migrations run automatically.</p>
      <h3>Private services and LAN access</h3>
      <p>Set <code>ENDPOINT_ALLOWED_HOSTS</code> in your <code>.env</code> to include actual trusted LAN host names or IP addresses without ports. To permit outbound REST or MCP calls to a private service you own, add its exact <code>host:port</code> to <code>ENDPOINT_ALLOWED_PRIVATE_DESTINATIONS</code> and restart Compose. Container localhost refers to the container itself.</p>
      <Note>Self-hosted Endpoint is designed for a private, trusted network. Do not forward its port to the public internet. Plain HTTP does not encrypt traffic. Keep both the database and encryption key volumes backed up together. Do not run docker compose down -v unless you intend to erase all saved data.</Note>
      <h3>Upgrade and develop</h3><p>Review the release notes, back up both volumes, replace the Compose file with the new release, set the versioned <code>ENDPOINT_IMAGE</code> in your existing .env, then pull and start again. See the repository for full instructions and the release process.</p>
      <div className="docs-link-list">
        <ExternalLink href={repository + '#run-locally-with-docker-no-source-checkout'}>Local installation and upgrades</ExternalLink>
        <ExternalLink href={repository + '#develop'}>Development setup and tests</ExternalLink>
        <ExternalLink href={repository + '/blob/main/RELEASING.md'}>Release and tagging guide</ExternalLink>
      </div>
    </>
  }
] }
