import http from 'node:http'
import assert from 'node:assert/strict'
import { testWorkspaceInterchange } from './workspace-interchange-smoke.mjs'

const base = process.env.ENDPOINT_TEST_BASE_URL ?? 'http://127.0.0.1:5080/api'
const username = process.env.ENDPOINT_TEST_USERNAME ?? 'ci-owner'
const password = process.env.ENDPOINT_TEST_PASSWORD ?? 'test-only-password'
const marker = 'endpoint-sensitive-workspace-fixture-value'
let cookie = ''
async function raw(path, method = 'GET', body = undefined, csrf = true, origin = null) {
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
async function call(path, method = 'GET', body = undefined, status = 200) {
  const result = await raw(path, method, body)
  assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.data)}`)
  return result.data
}
async function login() {
  const auth = await call('/auth/status')
  await call(auth.initialized ? '/auth/login' : '/auth/setup', 'POST', { username, password })
}
function clone(value) { return structuredClone(value) }
function hasDurableDraft(snapshot) {
  const workspace = snapshot.workspace
  const request = workspace.requests.find(r => r.id === 'test-request')
  assert(request, 'Saved request missing')
  assert.equal(request.collectionId, 'test-move')
  assert.equal(request.folderId, null)
  assert.equal(request.headers.find(h => h.key === 'Authorization').value, 'Bearer ' + marker)
  assert.match(request.body, new RegExp(marker))
  const environment=workspace.environments.find(e => e.id === 'test-env')
  assert.equal(environment.variables[0].value, marker)
  assert.equal(environment.baseUrl,undefined)
  assert.equal(environment.variables.find(variable=>variable.name==='baseUrl').value,'http://localhost:5000')
  assert.equal(workspace.selectedEnvironmentId, 'test-env')
  assert(!workspace.collections.some(c => c.id === 'test-collection'))
  assert(!workspace.folders.some(f => f.collectionId === 'test-collection'))
}
async function writeWorkspace() {
  const initial = await call('/workspace')
  assert.deepEqual(initial.workspace,{collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null})
  const updated = clone(initial)
  const w = updated.workspace
  w.collections.push({ id: 'test-collection', name: 'Organization test' }, { id: 'test-move', name: 'Move destination' })
  w.folders.push({ id: 'test-folder', name: 'Parent', collectionId: 'test-collection', parentFolderId: null },
    { id: 'test-child', name: 'Child', collectionId: 'test-collection', parentFolderId: 'test-folder' })
  w.requests.push({ id: 'test-request', collectionId: 'test-collection', folderId: 'test-child', name: 'Saved request',
    method: 'POST', url: 'http://localhost:5000/private/' + marker + '?token=' + marker,
    body: JSON.stringify({ password: marker }), query: [{ key: 'token', value: marker, enabled: true }],
    headers: [{ key: 'Authorization', value: 'Bearer ' + marker, enabled: true }], timeoutSeconds: 15, language: 'json' })
  w.environments.push({ id: 'test-env', name: 'Test environment', baseUrl: 'http://localhost:5000',
    variables: [{ name: 'secretToken', value: marker }] })
  w.environments.push({id:'explicit-env',name:'Explicit legacy override',baseUrl:'https://old.invalid',variables:[{name:'baseUrl',value:'https://chosen.invalid'}]})
  w.selectedEnvironmentId = 'test-env'
  assert.equal((await raw('/workspace', 'PUT', updated, false)).status, 403)
  assert.equal((await raw('/workspace', 'PUT', updated, true, 'https://example.org')).status, 403)
  const saved = await call('/workspace', 'PUT', updated)
  assert.equal(saved.revision, initial.revision + 1)
  assert.equal(saved.workspace.requests.find(r => r.id === 'test-request').folderId, 'test-child')
  assert.deepEqual(saved.workspace.environments.find(e=>e.id==='explicit-env').variables,[{name:'baseUrl',value:'https://chosen.invalid'}])
  assert.equal(saved.workspace.environments.find(e=>e.id==='explicit-env').baseUrl,undefined)

  // Two tabs attempting to save the same revision: exactly one succeeds.
  const left = clone(saved), right = clone(saved)
  left.workspace.collections.find(c => c.id === 'test-move').name = 'Concurrent A'
  right.workspace.collections.find(c => c.id === 'test-move').name = 'Concurrent B'
  const competing = await Promise.all([raw('/workspace', 'PUT', left), raw('/workspace', 'PUT', right)])
  assert.deepEqual(competing.map(r => r.status).sort(), [200, 409])
  const current = await call('/workspace')
  const duplicate = clone(current)
  duplicate.workspace.requests.push(clone(duplicate.workspace.requests[0]))
  await call('/workspace', 'PUT', duplicate, 400)
  const orphan = clone(current)
  orphan.workspace.requests.find(r => r.id === 'test-request').folderId = 'missing'
  await call('/workspace', 'PUT', orphan, 400)
  const cycle = clone(current)
  cycle.workspace.folders.find(f => f.id === 'test-folder').parentFolderId = 'test-child'
  await call('/workspace', 'PUT', cycle, 400)
  assert.equal((await call('/workspace')).revision, current.revision)

  // A move and deletion are atomic, without losing the moved request.
  const move = clone(current)
  const request = move.workspace.requests.find(r => r.id === 'test-request')
  request.collectionId = 'test-move'
  request.folderId = null
  move.workspace.folders = move.workspace.folders.filter(f => f.collectionId !== 'test-collection')
  move.workspace.collections = move.workspace.collections.filter(c => c.id !== 'test-collection')
  const moved = await call('/workspace', 'PUT', move)
  hasDurableDraft(moved)
  const revisionBeforeInterchange = moved.revision
  await testWorkspaceInterchange(call)
  assert.equal((await call('/workspace')).revision, revisionBeforeInterchange, 'Import/export must not save changes')
  const historyBefore = await call('/history')
  assert(historyBefore.entries.length > 0, 'Prior REST/runner attempts should be recorded')
  assert(historyBefore.entries.some(entry => entry.runId), 'Run history missing')

  const fixture = http.createServer((_req,res) => res.end('local fixture'))
  await new Promise((resolve,reject) => fixture.listen(5000, '127.0.0.1', resolve).once('error',reject))
  try {
    const response = await call('/rest/execute', 'POST', { method: 'GET',
      url: 'http://localhost:5000/' + marker + '?token=' + marker, headers: [{ key: 'Authorization', value: 'Bearer ' + marker, enabled: true }],
      body: null, timeoutSeconds: 3 })
    assert.equal(response.statusCode, 200)
    assert(!response.historyWarning)
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
  const history = await call('/history')
  assert(history.entries.some(entry => entry.destination === 'http://localhost:5000'))
  assert(!JSON.stringify(history).includes(marker), 'History leaked a path/query/header secret')
  console.log('Workspace CRUD/moves, validation, optimistic concurrency, import/export and redacted real history verified.')
}
async function readAfterRestart() {
  const saved = await call('/workspace')
  hasDurableDraft(saved)
  const history = await call('/history')
  assert(history.entries.length > 0 && history.entries.length <= 100)
  assert(!JSON.stringify(history).includes(marker))
  assert.equal((await raw('/history', 'DELETE', {}, false)).status, 403)
  await call('/history', 'DELETE', {})
  assert.deepEqual((await call('/history')).entries, [])
  hasDurableDraft(await call('/workspace'))
  console.log('Saved encrypted workspace and history survived API restart/new login; history clear preserves workspace.')
}
await call('/workspace', 'GET', undefined, 401)
await call('/history', 'GET', undefined, 401)
await login()
if (process.argv[2] === 'read') await readAfterRestart()
else await writeWorkspace()
