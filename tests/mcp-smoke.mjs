import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { startMcpFixture } from './mcp-fixture.mjs'

const base = process.env.ENDPOINT_TEST_BASE_URL ?? 'http://127.0.0.1:5080/api'
const username = process.env.ENDPOINT_TEST_USERNAME ?? 'ci-owner'
const password = process.env.ENDPOINT_TEST_PASSWORD ?? 'test-only-password'
const fixtureSecret = 'endpoint-mcp-fixture-credential-marker'
const toolSecret = 'endpoint-mcp-argument-marker'
const connectionFile = process.env.ENDPOINT_MCP_TEST_CONNECTION_FILE ?? '/tmp/endpoint-mcp-test-connection-id'
let cookie = ''
async function raw(path, method = 'GET', body, csrf = true, origin = null) {
  const headers = cookie ? { Cookie: cookie } : {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    if (csrf) headers['X-Endpoint-CSRF'] = '1'
  }
  if (origin) headers.Origin = origin
  const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const session = response.headers.get('set-cookie')
  if (session) cookie = session.split(';')[0]
  const text = await response.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: response.status, data }
}
async function call(path, method = 'GET', body, status = 200) {
  const result = await raw(path, method, body)
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.data)}`)
  return result.data
}
const login = async () => {
  const auth = await call('/auth/status')
  await call(auth.initialized ? '/auth/login' : '/auth/setup', 'POST', { username, password })
}
const operationPath = (id, action) => '/mcp/connections/' + id + '/' + action

async function verifyMcp() {
  const fixture = await startMcpFixture({ testMode: true })
  try {
    const initial = await call('/mcp/servers')
    assert.deepEqual(initial.servers, [], 'Fresh MCP workspace should be empty')
    const desired = structuredClone(initial)
    desired.servers.push({
      id: 'local-mcp-demo', name: 'CI fixture', url: 'http://localhost:5001/mcp',
      headers: [{ key: 'X-MCP-Test', value: fixtureSecret, enabled: true }]
    })
    desired.servers.push(
      { id: 'mcp-sse', name: 'SSE test', url: 'http://localhost:5001/mcp-sse', headers: [] },
      { id: 'mcp-redirect', name: 'Redirect test', url: 'http://localhost:5001/redirect', headers: [] },
      { id: 'mcp-blocked', name: 'Private blocked', url: 'http://127.0.0.1:59999/mcp', headers: [] },
      { id: 'mcp-metadata', name: 'Metadata blocked', url: 'http://169.254.169.254/mcp', headers: [] })
    assert.equal((await raw('/mcp/servers','PUT',desired,false)).status,403)
    assert.equal((await raw('/mcp/servers','PUT',desired,true,'https://example.test')).status,403)
    const saved = await call('/mcp/servers', 'PUT', desired)
    assert.equal(saved.revision, initial.revision + 1)
    await call('/mcp/servers', 'PUT', desired, 409)
    const invalid = structuredClone(saved)
    invalid.servers[0].url = 'http://user:password@localhost:5001/mcp'
    await call('/mcp/servers','PUT',invalid,400)
    assert.equal(fixture.calls.length, 0, 'Saving configs must never contact a server')

    assert.equal((await raw('/mcp/connect','POST',{serverId:'local-mcp-demo'},false)).status,403)
    const connected = await call('/mcp/connect','POST',{serverId:'local-mcp-demo'})
    assert(connected.connectionId)
    const id = connected.connectionId
    assert.equal(connected.serverName,'CafeLatte MCP Demo')
    assert(connected.tools.some(tool=>tool.name==='list_coffee_shops'))
    assert(connected.tools.some(tool=>tool.name==='large_display'),'Paginated tool discovery did not fetch second page')
    assert.equal((await call('/mcp/connect','POST',{serverId:'local-mcp-demo'})).connectionId,id,'Explicit reconnect should reattach to saved session')
    assert(connected.tools.find(tool=>tool.name==='echo_message').inputSchema.properties.message)
    assert(connected.resources.some(resource=>resource.uri==='demo://coffee/shops'))
    assert(connected.prompts.some(prompt=>prompt.name==='coffee_shop_summary'))
    assert(connected.capabilities.tools)
    assert(fixture.calls.some(c=>c.testHeader===fixtureSecret))
    const toolCalls = () => fixture.calls.filter(c=>c.method==='tools/call').length
    assert.equal(toolCalls(),0,'Discovery must never invoke tools')

    const tool = { name:'echo_message', arguments:{message:toolSecret}, confirmed:false }
    await call(operationPath(id,'tools/call'),'POST',tool,400)
    await call(operationPath(id,'tools/call'),'POST',{...tool,name:'not-discovered',confirmed:true},400)
    await call(operationPath(id,'tools/call'),'POST',{...tool,arguments:[],confirmed:true},400)
    await call(operationPath(id,'tools/call'),'POST',{...tool,arguments:{message:'x'.repeat(33*1024)},confirmed:true},400)
    assert.equal(toolCalls(),0)
    const invoked = await call(operationPath(id,'tools/call'),'POST',{...tool,confirmed:true})
    assert.equal(invoked.isError,false)
    assert(JSON.stringify(invoked.content).includes(toolSecret))
    assert.equal(toolCalls(),1)
    const resource = await call(operationPath(id,'resources/read'),'POST',{uri:'demo://coffee/shops'})
    assert(JSON.stringify(resource.content).includes('CafeLatte'))
    await call(operationPath(id,'resources/read'),'POST',{uri:'http://169.254.169.254/'},400)
    const prompt = await call(operationPath(id,'prompts/get'),'POST',{name:'coffee_shop_summary',arguments:{city:'Valencia'}})
    assert(JSON.stringify(prompt.content).includes('Valencia'))

    const logs = await call(operationPath(id,'logs'))
    for (const operation of ['connect/discover','tools/call','resources/read','prompts/get'])
      assert(logs.entries.some(entry=>entry.operation===operation))
    assert(!JSON.stringify(logs).includes(fixtureSecret))
    assert(!JSON.stringify(logs).includes(toolSecret))
    assert(!JSON.stringify(logs).includes('localhost'))
    await writeFile(connectionFile,id,{mode:0o600})

    const displayCap = await call(operationPath(id,'tools/call'),'POST',{name:'large_display',arguments:{},confirmed:true})
    assert.equal(displayCap.truncated,true)
    assert(JSON.stringify(displayCap.content).length < 4096)
    // SDK wire response size cap rejects an oversized peer response without returning the content.
    const oversized = await raw(operationPath(id,'tools/call'),'POST',{name:'oversized_result',arguments:{},confirmed:true})
    assert(oversized.status===502||oversized.status===504||oversized.data?.truncated===true)
    assert(JSON.stringify(oversized.data).length < 4096)
    await call('/mcp/connections/'+id,'DELETE',{})
    await call(operationPath(id,'tools/call'),'POST',{...tool,confirmed:true},404)

    // This server returns event-stream rather than JSON; resource content must still be real.
    const sse = await call('/mcp/connect','POST',{serverId:'mcp-sse'})
    const result = await call(operationPath(sse.connectionId,'tools/call'),'POST',{name:'list_coffee_shops',arguments:{},confirmed:true})
    assert(JSON.stringify(result.content).includes('CafeLatte'))
    const revised = await call('/mcp/servers')
    revised.servers.find(server=>server.id==='mcp-sse').name='Renamed SSE test'
    await call('/mcp/servers','PUT',revised)
    await call(operationPath(sse.connectionId,'tools/call'),'POST',{name:'list_coffee_shops',arguments:{},confirmed:true},404)
    for (const serverId of ['mcp-redirect','mcp-blocked','mcp-metadata']) {
      const blocked = await raw('/mcp/connect','POST',{serverId})
      assert([400, 502, 504].includes(blocked.status),serverId+' unexpectedly connected')
    }
    // Last permitted connect, then logout; the authenticated session and MCP session both close.
    const onLogout = await call('/mcp/connect','POST',{serverId:'local-mcp-demo'})
    await call('/auth/logout','POST',{})
    await call('/mcp/servers','GET',undefined,401)
    await login()
    await call(operationPath(onLogout.connectionId,'tools/call'),'POST',{...tool,confirmed:true},404)
    console.log('Official MCP SDK JSON/Streamable SSE discovery, explicit tool calls, resource/prompt reads, redacted logs, bounds, blocked targets, encrypted configs, logout and disconnect verified.')
  } finally { await fixture.stop() }
}
async function verifyAfterRestart(){
  const saved = await call('/mcp/servers')
  assert.equal(saved.servers.find(s=>s.id==='local-mcp-demo').headers[0].value,fixtureSecret)
  const id = await readFile(connectionFile,'utf8')
  const logs = await call(operationPath(id,'logs'))
  assert(logs.entries.some(entry=>entry.operation==='tools/call'))
  assert(!JSON.stringify(logs).includes(toolSecret))
  await call(operationPath(id,'tools/call'),'POST',{ name:'echo_message', arguments:{message:'test'}, confirmed:true },404)
  console.log('MCP configs and redacted log metadata survived restart/new login; live connections did not.')
}
async function verifyMicrosoftLearn() {
  const serverId = 'live-microsoft-learn-test'
  const existing = await call('/mcp/servers')
  const desired = structuredClone(existing)
  desired.servers.push({ id: serverId, name: 'Microsoft Learn live smoke', url: 'https://learn.microsoft.com/api/mcp', headers: [] })
  await call('/mcp/servers', 'PUT', desired)
  let id
  try {
    const connected = await call('/mcp/connect', 'POST', { serverId })
    id = connected.connectionId
    assert(id, 'Expected an actual Endpoint MCP connection')
    assert(connected.tools.some(tool => tool.name === 'microsoft_docs_search'), 'Microsoft Learn search tool not discovered')
    console.log('LIVE MCP connected:', connected.serverName, '; discovered:', connected.tools.map(tool => tool.name).join(', '))
    const result = await call(operationPath(id, 'tools/call'), 'POST', {
      name: 'microsoft_docs_search',
      arguments: { query: 'C# Dictionary performance' },
      confirmed: true
    })
    assert.equal(result.isError, false, 'Microsoft Learn reported a tool error')
    assert(JSON.stringify(result.content).includes('learn.microsoft.com'), 'Expected a genuine Microsoft Learn result URL')
    console.log('LIVE MCP PASS: Endpoint connected to Microsoft Learn, discovered tools and received documentation results from the real remote server.')
  } finally {
    if (id) await call('/mcp/connections/' + id, 'DELETE', {})
    const current = await call('/mcp/servers')
    current.servers = current.servers.filter(server => server.id !== serverId)
    await call('/mcp/servers', 'PUT', current)
  }
}
await call('/mcp/servers','GET',undefined,401)
await call('/mcp/connect','POST',{serverId:'local-mcp-demo'},401)
await login()
if(process.argv[2]==='read')await verifyAfterRestart()
else { await verifyMcp(); await verifyMicrosoftLearn() }
