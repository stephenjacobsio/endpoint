import assert from 'node:assert/strict'

const base = process.env.ENDPOINT_TEST_URL || 'http://127.0.0.1:5080'
const password = 'test-only-password'
async function api(path, { cookie, method = 'GET', body, status = 200 } = {}) {
  const headers = { Accept: 'application/json' }
  if (cookie) headers.Cookie = cookie
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json'
    headers['X-Endpoint-CSRF'] = '1'
  }
  const response = await fetch(base + '/api/' + path, { method, headers,
    ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }), signal: AbortSignal.timeout(10000) })
  assert.equal(response.status, status, method + ' ' + path)
  const session = response.headers.getSetCookie().find(value => value.startsWith('Endpoint.Session='))
  return { session: session?.split(';', 1)[0], data: await response.json().catch(() => null) }
}

const owner = await api('auth/login', {method:'POST', body:{username:'ci-owner',password}})
const status = await api('auth/status')
assert.equal(status.data.registrationEnabled,true)
const second = await api('auth/signup', {method:'POST', body:{username:'ci-second',password}})
await api('auth/signup', {method:'POST', body:{username:'CI-SECOND',password},status:409})
assert.ok(owner.session && second.session)
const firstWorkspace = (await api('workspace', {cookie:owner.session})).data
const secondWorkspace = (await api('workspace', {cookie:second.session})).data
assert.equal(secondWorkspace.revision,1)
assert.deepEqual(secondWorkspace.workspace,{collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null})
secondWorkspace.workspace.collections.push({id:'second',name:'Second account collection'})
secondWorkspace.workspace.requests.push({id:'second-request',collectionId:'second',folderId:null,name:'Second account only',
  method:'GET',url:'http://localhost:5000',body:null,query:[],headers:[],timeoutSeconds:15,language:'json'})
await api('workspace', {cookie:second.session,method:'PUT',body:secondWorkspace})
assert.deepEqual((await api('workspace',{cookie:owner.session})).data,firstWorkspace)
await api('preferences',{cookie:owner.session,method:'PUT',body:{theme:'light',layout:'stacked',defaultTimeoutSeconds:27}})
assert.deepEqual((await api('preferences',{cookie:second.session})).data,{theme:'dark',layout:'side',defaultTimeoutSeconds:15})
await api('preferences',{cookie:owner.session,method:'PUT',body:{layout:'other'},status:400})
await api('preferences',{cookie:owner.session,method:'PUT',body:{defaultTimeoutSeconds:31},status:400})
await api('preferences',{cookie:owner.session,method:'PUT',body:{defaultTimeoutSeconds:0},status:400})
await api('preferences',{cookie:second.session,method:'PUT',body:{theme:'dark'}})
assert.deepEqual((await api('preferences',{cookie:owner.session})).data,{theme:'light',layout:'stacked',defaultTimeoutSeconds:27})
await api('preferences',{cookie:owner.session,method:'PUT',body:{theme:'dark'}})
assert.deepEqual((await api('preferences',{cookie:owner.session})).data,{theme:'dark',layout:'stacked',defaultTimeoutSeconds:27})
const firstMcp=(await api('mcp/servers',{cookie:owner.session})).data
const secondMcp=(await api('mcp/servers',{cookie:second.session})).data
assert.deepEqual(secondMcp.servers,[])
secondMcp.servers.push({id:'second-mcp',name:'Second account MCP',url:'http://localhost:5001/mcp',headers:[]})
await api('mcp/servers',{cookie:second.session,method:'PUT',body:secondMcp})
assert.deepEqual((await api('mcp/servers',{cookie:owner.session})).data,firstMcp)
assert.equal((await api('history',{cookie:second.session})).data.entries.length,0)
assert.ok((await api('history',{cookie:owner.session})).data.entries.length > 0)
await api('auth/logout',{cookie:second.session,method:'POST'})
const logged=(await api('auth/login',{method:'POST',body:{username:'CI-SECOND',password}})).session
assert.equal((await api('workspace',{cookie:logged})).data.workspace.requests[0].name,'Second account only')
console.log('PASS: multiple users, case-insensitive login, and independent workspace, preferences and MCP configuration')
