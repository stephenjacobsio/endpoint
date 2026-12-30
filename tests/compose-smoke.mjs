/**
 * Clean-install smoke against the exact image intended for distribution.
 * Usage: ENDPOINT_IMAGE=endpoint:ci node tests/compose-smoke.mjs
 * Only the image-only Compose file and a generated .env are copied into an
 * isolated directory. No build context, source tree, or host database is used.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const image = process.env.ENDPOINT_IMAGE
assert.ok(image, 'Set ENDPOINT_IMAGE to an already available Endpoint image.')
// Read the version from the repository for an independent expected value; no source is
// copied into the installation itself. A wrong image/tag must fail even if it is healthy.
const expectedVersion = process.env.APP_VERSION || '0.0.0-dev'
assert.match(expectedVersion, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Repository package version must be valid.')
const project = 'endpoint-smoke-' + randomBytes(6).toString('hex')
const databasePassword = randomBytes(24).toString('hex')
const ownerPassword = randomBytes(24).toString('hex')
const draftCanary = 'draft-secret-' + randomBytes(12).toString('hex')
const serverCanary = 'server-secret-' + randomBytes(12).toString('hex')
const username = 'compose-smoke-owner'
const directory = mkdtempSync(join(tmpdir(), 'endpoint-compose-smoke-'))
const releaseFile = fileURLToPath(new URL('../compose.release.yml', import.meta.url))
let cookie = ''
let composeArgs
let composeEnv
let cleaned = false
let started = false
let expectedImageId

function redact(value) {
  let text = String(value ?? '')
  for (const secret of [databasePassword, ownerPassword, draftCanary, serverCanary, cookie]) {
    if (secret) text = text.split(secret).join('[redacted]')
  }
  return text
}

function docker(args, { timeout = 120_000, env = process.env } = {}) {
  try {
    return execFileSync('docker', args, {
      cwd: directory, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      timeout, maxBuffer: 4 * 1024 * 1024,
    }).trim()
  } catch (error) {
    // Never attach the full environment, request payload, or session cookie.
    throw new Error(redact('Docker command failed: ' + args.slice(0, 3).join(' ') + '\n' +
      (error.stderr || error.message)))
  }
}

function compose(args, timeout = 120_000) {
  return docker([...composeArgs, ...args], { timeout, env: composeEnv })
}

function cleanup() {
  if (cleaned) return true
  cleaned = true
  let ok = true
  if (started && composeArgs && composeEnv) {
    try {
      compose(['down', '--volumes', '--remove-orphans', '--timeout', '10'], 120_000)
    } catch (error) {
      ok = false
      console.error(redact(error.message))
    }
  }
  rmSync(directory, { recursive:true, force:true })
  return ok
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    cleanup()
    process.exit(signal === 'SIGINT' ? 130 : 143)
  })
}
process.once('exit', () => { cleanup() })

async function reservePort() {
  const probe = createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '0.0.0.0', resolve)
  })
  const port = probe.address().port
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()))
  return port
}

function inspectContainers(port) {
  const endpoint = compose(['ps', '-q', 'endpoint'])
  const postgres = compose(['ps', '-q', 'postgres'])
  assert.ok(endpoint && postgres, 'Both release services must be running.')
  const [appInfo, databaseInfo] = JSON.parse(docker(['inspect', endpoint, postgres]))
  assert.equal(appInfo.Image, expectedImageId, 'The running app must use the exact local candidate or anonymously pulled image.')
  const bindings = appInfo.HostConfig.PortBindings ?? {}
  assert.deepEqual(Object.keys(bindings), ['8080/tcp'], 'Only the app HTTP port should be published.')
  const appBindings = bindings['8080/tcp']
  assert.ok(appBindings?.length && appBindings.every(binding =>
    ['', '0.0.0.0', '::'].includes(binding.HostIp ?? '') && binding.HostPort === String(port)),
    'Endpoint must publish the configured port on all interfaces.')
  assert.equal(appInfo.HostConfig.PublishAllPorts, false, 'Endpoint must not auto-publish other exposed ports.')
  assert.equal(Object.keys(databaseInfo.HostConfig.PortBindings ?? {}).length, 0, 'PostgreSQL must not publish a host port.')
  assert.equal(databaseInfo.HostConfig.PublishAllPorts, false, 'PostgreSQL must not auto-publish exposed ports.')
  assert.ok(Object.values(databaseInfo.NetworkSettings.Ports ?? {}).every(bindings => !bindings?.length),
    'PostgreSQL must not have runtime host port bindings.')
  const runtimeBindings = appInfo.NetworkSettings.Ports?.['8080/tcp']
  // Docker may report an additional IPv6 wildcard mapping depending on daemon/network configuration.
  assert.ok(runtimeBindings?.some(binding => binding.HostIp === '0.0.0.0') &&
    runtimeBindings.every(binding => ['0.0.0.0', '::'].includes(binding.HostIp) && binding.HostPort === String(port)),
    'Actual Endpoint port mapping must publish the configured port on all IPv4 interfaces (and optionally IPv6).')
  assert.ok(Object.entries(appInfo.NetworkSettings.Ports ?? {}).every(([name, mappings]) =>
    name === '8080/tcp' || !mappings?.length), 'No other Endpoint ports may be published.')
  assert.equal(databaseInfo.HostConfig.NetworkMode, appInfo.HostConfig.NetworkMode, 'Services must share their private Compose network.')
  assert.notEqual(appInfo.HostConfig.NetworkMode, 'host')
  const keys = appInfo.Mounts.find(mount => mount.Destination === '/app/keys')
  const database = databaseInfo.Mounts.find(mount => mount.Destination === '/var/lib/postgresql')
  assert.ok(keys?.Type === 'volume' && keys.Name, 'ASP.NET Data Protection keys require a persistent named volume.')
  assert.ok(database?.Type === 'volume' && database.Name, 'PostgreSQL requires a persistent named volume.')
  assert.equal(appInfo.Mounts.some(mount => mount.Type === 'bind'), false, 'Image-only app cannot depend on host source files.')
  assert.equal(appInfo.State.Health.Status, 'healthy', 'Endpoint container healthcheck must pass.')
  assert.equal(databaseInfo.State.Health.Status, 'healthy', 'PostgreSQL container healthcheck must pass.')
  return { endpoint, postgres, keys: keys.Name, database: database.Name }
}

async function waitForHealth(base) {
  const deadline = Date.now() + 240_000
  let last = 'not reachable'
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base + '/api/health', { redirect:'error', signal: AbortSignal.timeout(3000) })
      if (response.ok) {
        const health = await response.json()
        if (health.status === 'healthy' && health.database === 'connected') return health
        last = 'database not connected'
      } else last = 'HTTP ' + response.status
    } catch (error) { last = error.name }
    await delay(1500)
  }
  throw new Error('Endpoint health did not become ready: ' + last)
}

async function api(base, path, { method = 'GET', body, authenticated = false, status = 200, csrf = true } = {}) {
  const headers = { Accept: 'application/json' }
  if (authenticated) {
    assert.ok(cookie, 'An authenticated call requires the test session cookie.')
    headers.Cookie = cookie
  }
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json'
    if (csrf) headers['X-Endpoint-CSRF'] = '1'
  }
  const response = await fetch(base + '/api/' + path, {
    method, headers, redirect:'manual', signal: AbortSignal.timeout(20_000),
    ...(method === 'GET' ? {} : {body: JSON.stringify(body ?? {})}),
  })
  assert.equal(response.status, status, method + ' /api/' + path + ' returned an unexpected status.')
  const contentType = response.headers.get('content-type') ?? ''
  return { response, data: contentType.includes('json') ? await response.json() : null }
}

// Direct HTTP keeps the TCP destination on loopback while independently controlling the
// Host header. Unlike fetch this does not depend on Undici's Host normalization behavior.
async function apiWithHost(port, host, path, { method = 'GET', body, origin, authenticated = false, status = 200 } = {}) {
  const headers = { Host: host, Accept:'application/json' }
  if (authenticated) {
    assert.ok(cookie, 'An authenticated call requires the test session cookie.')
    headers.Cookie = cookie
  }
  if (origin) headers.Origin = origin
  const payload = method === 'GET' ? undefined : JSON.stringify(body ?? {})
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['Content-Length'] = Buffer.byteLength(payload)
    headers['X-Endpoint-CSRF'] = '1'
  }
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname:'127.0.0.1', port, path:'/api/' + path, method, headers,
      signal:AbortSignal.timeout(20_000) }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        try {
          assert.equal(response.statusCode, status, method + ' /api/' + path + ' returned an unexpected status for Host ' + host + '.')
          const contentType = response.headers['content-type'] ?? ''
          resolve(contentType.includes('json') ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null)
        } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
    req.end(payload)
  })
}

async function inspectLanHost(port) {
  const host = 'endpoint.home.arpa:' + port
  const origin = 'http://' + host
  const session = await apiWithHost(port, host, 'auth/status', {authenticated:true})
  assert.equal(session.authenticated, true, 'A configured LAN host must accept an authenticated GET.')
  assert.equal(session.username, username)
  await apiWithHost(port, host, 'preferences', {method:'PUT',authenticated:true,origin,body:{theme:'dark'}})
  assert.equal((await apiWithHost(port,host,'preferences',{authenticated:true})).theme, 'dark', 'A same-origin LAN mutation must persist.')
  await apiWithHost(port, host, 'preferences', {method:'PUT',authenticated:true,origin:'http://untrusted.home.arpa:' + port,body:{theme:'light'},status:403})
  assert.equal((await apiWithHost(port,host,'preferences',{authenticated:true})).theme, 'dark', 'A cross-origin mutation must not change preferences.')
  await apiWithHost(port, host, 'preferences', {method:'PUT',authenticated:true,origin,body:{theme:'light'}})
  await apiWithHost(port, 'untrusted.home.arpa:' + port, 'health/live', {status:400})
}

async function inspectExpectedVersion(base) {
  const health = await waitForHealth(base)
  assert.equal(health.version, expectedVersion, 'Packaged API version must match the repository release version.')
  const live = (await api(base, 'health/live')).data
  assert.equal(live.version, expectedVersion, 'Liveness endpoint must serve the same release version.')
}

async function inspectStaticUi(base) {
  const response = await fetch(base + '/', { redirect:'error', signal: AbortSignal.timeout(15_000) })
  assert.equal(response.status, 200, 'The image must serve the UI from its root URL.')
  assert.match(response.headers.get('content-type') ?? '', /text\/html/)
  const html = await response.text()
  assert.match(html, /id=["']root["']/, 'The React app mount point is missing from the image.')
  const script = html.match(/<script\b[^>]*\bsrc=["']([^"']+\.js)["'][^>]*>/i)?.[1]
  const stylesheet = html.match(/<link\b[^>]*\bhref=["']([^"']+\.css)["'][^>]*>/i)?.[1]
  assert.ok(script && stylesheet, 'The image must contain compiled JavaScript and CSS assets.')
  for (const [path, media] of [[script, /javascript/], [stylesheet, /text\/css/]]) {
    const url = new URL(path, base)
    assert.equal(url.origin, base, 'Assets must be served by the local image, not a CDN.')
    const asset = await fetch(url, { redirect:'error', signal: AbortSignal.timeout(15_000) })
    assert.equal(asset.status, 200)
    assert.match(asset.headers.get('content-type') ?? '', media)
    assert.ok((await asset.arrayBuffer()).byteLength > 100, 'Compiled asset is missing or empty.')
  }
}

function saveCookie(response) {
  const cookies = response.headers.getSetCookie()
  const session = cookies.find(value => value.startsWith('Endpoint.Session='))
  assert.ok(session && /;\s*httponly\b/i.test(session) && /;\s*samesite=strict\b/i.test(session), 'Expected local HttpOnly, SameSite=Strict auth cookie.')
  cookie = session.split(';', 1)[0]
  assert.ok(cookie.length > 30, 'Session cookie was unexpectedly empty.')
}

function queryDatabase(sql) {
  return compose(['exec', '-T', 'postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'endpoint', '-d', 'endpoint', '-Atc', sql])
}

function inspectEncryptedStorage() {
  // Canary values are synthetic hex strings. Return only counts/booleans, never raw DB content.
  const workspace = queryDatabase(`SELECT count(*)::text || ':' || coalesce(bool_and(position('${draftCanary}' in "ProtectedDocument") = 0),false)::text FROM "SavedWorkspaces"`)
  const servers = queryDatabase(`SELECT count(*)::text || ':' || coalesce(bool_and(position('${serverCanary}' in "ProtectedDocument") = 0),false)::text FROM "McpSavedServers"`)
  const owner = queryDatabase(`SELECT count(*)::text || ':' || coalesce(bool_and(position('${ownerPassword}' in "PasswordHash") = 0),false)::text FROM "OwnerAccounts"`)
  assert.equal(workspace, '1:true', 'Workspace document must be present and not contain plaintext canary.')
  assert.equal(servers, '1:true', 'MCP configuration must be present and not contain plaintext canary.')
  assert.equal(owner, '1:true', 'Owner must be unique and password not stored in plaintext.')
}

try {
  const port = await reservePort()
  const base = 'http://127.0.0.1:' + port
  copyFileSync(releaseFile, join(directory, 'compose.yml'))
  const settings = {
    ENDPOINT_IMAGE: image, POSTGRES_PASSWORD: databasePassword,
    ENDPOINT_PORT: String(port), ENDPOINT_ALLOWED_PRIVATE_DESTINATIONS: '',
    ENDPOINT_ALLOWED_HOSTS: 'localhost;127.0.0.1;[::1];endpoint.home.arpa',
  }
  // Explicit env prevents developer/CI shell settings from overriding isolated test defaults.
  composeEnv = { ...process.env, ...settings }
  writeFileSync(join(directory, '.env'), Object.entries(settings).map(([key,value]) => key + '=' + value).join('\n') + '\n', {mode:0o600})
  composeArgs = ['compose', '--project-name', project, '--project-directory', directory,
    '--env-file', join(directory,'.env'), '-f', join(directory,'compose.yml')]
  expectedImageId = docker(['image','inspect','--format','{{.Id}}',image])
  assert.match(expectedImageId, /^sha256:[a-f0-9]{64}$/, 'The supplied image must be loaded locally.')
  const releaseConfig = JSON.parse(compose(['config', '--format', 'json']))
  assert.equal(releaseConfig.services.endpoint.image, image, 'Release file must use the supplied image.')
  assert.equal(releaseConfig.services.endpoint.environment.AllowedHosts, settings.ENDPOINT_ALLOWED_HOSTS, 'Release file must pass the explicit AllowedHosts list.')
  assert.equal(releaseConfig.services.endpoint.build, undefined, 'Release file must not have a build context.')
  assert.equal(releaseConfig.services.endpoint.depends_on.postgres.condition,'service_healthy','The API must wait for PostgreSQL health.')
  assert.ok(releaseConfig.services.endpoint.healthcheck?.test?.length,'Release API healthcheck is missing.')
  assert.ok(releaseConfig.services.postgres.healthcheck?.test?.length,'Release database healthcheck is missing.')
  assert.equal((releaseConfig.services.postgres.ports ?? []).length, 0, 'Release file must not publish the database.')
  const ports = releaseConfig.services.endpoint.ports ?? []
  assert.equal(ports.length, 1)
  assert.ok(['', '0.0.0.0'].includes(ports[0].host_ip ?? ''), 'Release file must publish on all IPv4 interfaces.')
  assert.equal(Number(ports[0].published), port)
  assert.equal(Number(ports[0].target), 8080)

  started = true
  console.log('Starting clean image-only Compose installation…')
  compose(['up','-d','--no-build','--pull','missing','--wait','--wait-timeout','240'], 360_000)
  await inspectExpectedVersion(base)
  const before = inspectContainers(port)
  await inspectStaticUi(base)
  const fresh = (await api(base,'auth/status')).data
  assert.equal(fresh.initialized,false)
  assert.equal(fresh.authenticated,false)
  await api(base,'workspace',{status:401})
  await api(base,'mcp/servers',{status:401})
  const setup = await api(base,'auth/setup',{method:'POST',body:{username,password:ownerPassword}})
  assert.equal(setup.data.authenticated,true)
  saveCookie(setup.response)
  await api(base,'auth/setup',{method:'POST',body:{username:'second-owner',password:ownerPassword},status:409})
  await api(base,'preferences',{method:'PUT',authenticated:true,body:{theme:'light'},csrf:false,status:403})
  await api(base,'preferences',{method:'PUT',authenticated:true,body:{theme:'light'}})
  await inspectLanHost(port)

  const draft = (await api(base,'workspace',{authenticated:true})).data
  assert.deepEqual(draft.workspace,{collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null},'New installation must start empty.')
  draft.workspace.collections.push({id:'compose-collection',name:'Compose test collection'})
  draft.workspace.requests.push({id:'compose-request',collectionId:'compose-collection',folderId:null,name:'Compose persisted draft',
    method:'GET',url:'http://localhost:5000',body:null,query:[],headers:[{key:'Authorization',value:draftCanary,enabled:false}],
    timeoutSeconds:15,language:'json'})
  const savedDraft = (await api(base,'workspace',{method:'PUT',authenticated:true,body:draft})).data
  assert.equal(savedDraft.revision,draft.revision+1)

  const configs = (await api(base,'mcp/servers',{authenticated:true})).data
  assert.deepEqual(configs.servers, [], 'Fresh MCP workspace should be empty.')
  configs.servers.push({id:'compose-mcp',name:'Compose test server',url:'http://localhost:5001/mcp',headers:[{key:'Authorization',value:serverCanary,enabled:false}]})
  const savedConfigs = (await api(base,'mcp/servers',{method:'PUT',authenticated:true,body:configs})).data
  assert.equal(savedConfigs.revision,configs.revision+1)
  inspectEncryptedStorage()

  console.log('Recreating both services while preserving named data and key volumes…')
  compose(['down','--remove-orphans','--timeout','10'])
  compose(['up','-d','--no-build','--pull','missing','--wait','--wait-timeout','240'], 360_000)
  await inspectExpectedVersion(base)
  const after = inspectContainers(port)
  assert.notEqual(after.endpoint,before.endpoint,'Endpoint container was not recreated.')
  assert.notEqual(after.postgres,before.postgres,'PostgreSQL container was not recreated.')
  assert.equal(after.database,before.database,'PostgreSQL named volume changed.')
  assert.equal(after.keys,before.keys,'Data Protection key volume changed.')
  await inspectStaticUi(base)

  const authenticated = (await api(base,'auth/status',{authenticated:true})).data
  assert.equal(authenticated.initialized,true)
  assert.equal(authenticated.authenticated,true,'Cookie must survive full container recreation through the key volume.')
  assert.equal(authenticated.username,username)
  await api(base,'auth/setup',{method:'POST',body:{username:'second-owner',password:ownerPassword},status:409})
  assert.equal((await api(base,'preferences',{authenticated:true})).data.theme,'light')
  await inspectLanHost(port)
  assert.deepEqual((await api(base,'workspace',{authenticated:true})).data,savedDraft,'Workspace revision/content did not survive recreation.')
  assert.deepEqual((await api(base,'mcp/servers',{authenticated:true})).data,savedConfigs,'MCP configurations did not survive recreation.')
  inspectEncryptedStorage()
  await api(base,'auth/logout',{method:'POST',authenticated:true,body:{}})
  cookie=''
  await api(base,'workspace',{status:401})
  await api(base,'auth/login',{method:'POST',body:{username,password:'wrong-password'},status:401})
  const login = await api(base,'auth/login',{method:'POST',body:{username,password:ownerPassword}})
  saveCookie(login.response)
  assert.equal((await api(base,'auth/status',{authenticated:true})).data.authenticated,true)
  console.log('PASS: image-only release version, first run, LAN-accessible app binding and host/origin filtering, private database, one owner, encrypted persistence and session across full recreation.')
} catch (error) {
  console.error(redact(error.message ?? error))
  if (started) {
    try { console.error(redact(compose(['logs','--no-color','--tail','80'], 20_000))) }
    catch (logError) { console.error(redact(logError.message)) }
  }
  process.exitCode = 1
} finally {
  if (!cleanup()) process.exitCode = 1
}
