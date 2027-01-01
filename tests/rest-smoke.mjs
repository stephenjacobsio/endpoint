import http from 'node:http'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'

// The fixture is exclusively local and controlled by this test. Never use a live external service.
const fixturePort = 5000
const fixtureUrl = `http://localhost:${fixturePort}`
const base = process.env.ENDPOINT_TEST_BASE_URL ?? 'http://127.0.0.1:5080/api'
const username = process.env.ENDPOINT_TEST_USERNAME ?? 'ci-owner'
const password = process.env.ENDPOINT_TEST_PASSWORD ?? 'test-only-password'
let requestCount = 0, writes = 0
const requests = []
const fixture = http.createServer(async (req, res) => {
  const url = new URL(req.url, fixtureUrl)
  requestCount++
  requests.push({ method: req.method, path: url.pathname, at: performance.now() })
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Set-Cookie', 'fixture-token=must-not-display')
  if (url.pathname === '/redirect') {
    res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }).end()
    return
  }
  if (url.pathname === '/large') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('x'.repeat(300_000))
    return
  }
  if (url.pathname === '/slow') {
    await wait(1800)
    if (req.destroyed || res.destroyed) return
  }
  if (url.pathname === '/throttle') {
    res.writeHead(429).end(JSON.stringify({ error: 'try later' }))
    return
  }
  if (req.method === 'POST') writes++
  const chunks = []
  try {
    for await (const chunk of req) chunks.push(chunk)
  } catch (error) {
    if (req.destroyed || error.code === 'ECONNRESET') return
    throw error
  }
  if (url.pathname === '/graphql') {
    const envelope = JSON.parse(Buffer.concat(chunks).toString())
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json') || typeof envelope.query !== 'string') {
      res.writeHead(400).end(JSON.stringify({ errors: [{ message: 'Expected GraphQL HTTP POST envelope' }] }))
      return
    }
    if (envelope.operationName === 'EndpointSchema') {
      res.end(JSON.stringify({ data: { __schema: { queryType: { name: 'Query' } } } }))
    } else {
      res.end(JSON.stringify({ data: { item: { id: envelope.variables?.id } }, operation: envelope.operationName }))
    }
    return
  }
  res.end(JSON.stringify({ name: 'CafeLatte', method: req.method, query: url.searchParams.get('page'),
    header: req.headers['x-fixture-test'] ?? null, body: Buffer.concat(chunks).toString() }))
})
await new Promise((resolve, reject) => fixture.listen(fixturePort, '127.0.0.1', resolve).once('error', reject))
let cookie = ''
async function call(path, method = 'GET', body = undefined, status = 200, csrf = true) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    if (csrf) headers['X-Endpoint-CSRF'] = '1'
  }
  const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const session = response.headers.get('set-cookie')
  if (session) cookie = session.split(';')[0]
  const text = await response.text()
  assert.equal(response.status, status, `${method} ${path}: ${text}`)
  if (!text) return null
  return JSON.parse(text)
}
const request = (url = fixtureUrl + '/api/shops', extra = {}) =>
  ({ method: 'GET', url, timeoutSeconds: 3, headers: [], body: null, ...extra })
async function poll(id, condition, maxMs = 10_000) {
  const started = performance.now()
  do {
    const status = await call('/rest/runs/' + id)
    if (condition(status)) return status
    await wait(100)
  } while (performance.now() - started < maxMs)
  throw new Error('Runner did not reach expected state')
}
try {
  await call('/rest/execute', 'POST', request(), 401)
  const auth = await call('/auth/status')
  await call(auth.initialized ? '/auth/login' : '/auth/setup', 'POST', { username, password })
  await call('/rest/execute', 'POST', request(), 403, false)

  const response = await call('/rest/execute', 'POST', request(fixtureUrl + '/api/shops?page=3', {
    headers: [{ key: 'X-Fixture-Test', value: 'verified', enabled: true }]
  }))
  assert.equal(response.statusCode, 200)
  assert.equal(JSON.parse(response.body).query, '3')
  assert.equal(JSON.parse(response.body).header, 'verified')
  assert(response.elapsedMs >= 0)
  assert.equal(response.headers.find(h => h.key.toLowerCase() === 'set-cookie').value, '[redacted]')

  const post = await call('/rest/execute', 'POST', request(fixtureUrl + '/api/shops', {
    method: 'POST', body: '{"name":"Coffee"}'
  }))
  assert.equal(post.statusCode, 200)
  assert.equal(JSON.parse(post.body).body, '{"name":"Coffee"}')
  assert.equal(writes, 1)

  // The GraphQL editor uses the same real, guarded HTTP transport. Exercise a
  // query with variables and an explicit schema introspection through the API.
  const graphql = (body) => request(fixtureUrl + '/graphql', {
    method: 'POST', headers: [{key:'Content-Type',value:'application/json',enabled:true}], body: JSON.stringify(body)
  })
  const graph = await call('/rest/execute', 'POST', graphql({
    query:'query Item($id: ID!) { item(id: $id) { id } }', variables:{id:'42'}, operationName:'Item'
  }))
  assert.equal(graph.statusCode, 200)
  assert.deepEqual(JSON.parse(graph.body), {data:{item:{id:'42'}}, operation:'Item'})
  const schema = await call('/rest/execute', 'POST', graphql({query:'query EndpointSchema { __schema { queryType { name } } }',operationName:'EndpointSchema'}))
  assert.equal(schema.statusCode, 200)
  assert.equal(JSON.parse(schema.body).data.__schema.queryType.name,'Query')
  console.log('GraphQL query variables and schema inspection relayed through the real HTTP transport.')

  const beforeBlocked = requestCount
  for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://[fd00:ec2::254]/',
    'http://127.0.0.1:4999/', 'http://100.100.100.200/', 'http://metadata.google.internal/',
    'file:///etc/passwd', 'http://user:password@localhost:5000/']) {
    await call('/rest/execute', 'POST', request(url), 400)
  }
  await call('/rest/execute', 'POST', request(undefined, {
    headers: [{ key: 'Host', value: 'metadata.google.internal', enabled: true }]
  }), 400)
  assert.equal(requestCount, beforeBlocked)
  const redirected = await call('/rest/execute', 'POST', request(fixtureUrl + '/redirect'))
  assert.equal(redirected.statusCode, 302, 'Redirects are shown but must not be followed')
  assert.equal(requestCount, beforeBlocked + 1)

  const large = await call('/rest/execute', 'POST', request(fixtureUrl + '/large'))
  assert.equal(large.truncated, true)
  assert.equal(large.body.length, 256 * 1024)
  const timeout = await call('/rest/execute', 'POST', request(fixtureUrl + '/slow', { timeoutSeconds: 1 }))
  assert.equal(timeout.statusCode, 0)
  assert.match(timeout.error, /timed out/i)

  const start = performance.now()
  const run = await call('/rest/runs', 'POST', {
    request: request(), count: 3, intervalSeconds: 1, confirmNonIdempotent: false
  })
  const completed = await poll(run.id, s => !!s.finishedAt)
  assert.equal(completed.state, 'completed')
  assert.equal(completed.completed, 3)
  assert.equal(completed.succeeded, 3)
  assert.equal(completed.failed, 0)
  assert.equal(completed.results.length, 3)
  assert(performance.now() - start >= 1900)
  const three = requests.filter(r => r.path === '/api/shops').slice(-3)
  assert(three[1].at - three[0].at >= 950 && three[2].at - three[1].at >= 950)
  console.log('Sequential runner: 3 real requests, 1-second gaps, status and latency verified.')

  const writeBefore = writes
  await call('/rest/runs', 'POST', {
    request: request(undefined, { method: 'POST', body: '{}' }), count: 2, intervalSeconds: 1, confirmNonIdempotent: false
  }, 400)
  assert.equal(writes, writeBefore)
  const cancellable = await call('/rest/runs', 'POST', {
    request: request(undefined, { method: 'POST', body: '{}' }), count: 5, intervalSeconds: 2, confirmNonIdempotent: true
  })
  await poll(cancellable.id, s => s.completed >= 1)
  await call('/rest/runs/' + cancellable.id, 'DELETE', {})
  const stopped = await poll(cancellable.id, s => !!s.finishedAt)
  assert.equal(stopped.state, 'cancelled')
  assert(stopped.completed < 5)
  const stoppedCount = writes
  await wait(2200)
  assert.equal(writes, stoppedCount, 'Cancellation must prevent further iterations')
  assert(writes > writeBefore)
  console.log('Cancellation, explicit write confirmation, response limit, CSRF, auth, timeout and SSRF safeguards passed.')
} finally {
  fixture.closeAllConnections()
  await new Promise(resolve => fixture.close(resolve))
}
