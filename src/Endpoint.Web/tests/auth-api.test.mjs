import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/features/auth/auth-api.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
})
const { getAuthStatus, authMutation } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))

test('auth status must come from the authenticated same-origin backend', async t => {
  const payload = { initialized: true, authenticated: true, username: 'owner' }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/auth/status')
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.cache, 'no-store')
    return Response.json(payload)
  })
  assert.deepEqual(await getAuthStatus(), payload)
})

test('HTML fallback and malformed auth responses never grant a session', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<html/>', {
    headers: { 'Content-Type': 'text/html' },
  }))
  await assert.rejects(getAuthStatus(), /unavailable/)
  fetch.mock.mockImplementation(async () => Response.json({ initialized: true, authenticated: true }))
  await assert.rejects(getAuthStatus(), /Invalid authentication status/)
})

test('authentication mutations send JSON, cookies and the explicit CSRF marker', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/auth/setup')
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.headers['X-Endpoint-CSRF'], '1')
    assert.deepEqual(JSON.parse(options.body), { username: 'owner', password: 'Example only!' })
    return Response.json({ ok: true })
  })
  await authMutation('setup', { username: 'owner', password: 'Example only!' })
  fetch.mock.mockImplementation(async () => Response.json({ error: 'Owner already exists.' }, { status: 409 }))
  await assert.rejects(authMutation('setup'), /Owner already exists/)
  fetch.mock.mockImplementation(async () => new Response('<html/>', { headers: { 'Content-Type': 'text/html' } }))
  await assert.rejects(authMutation('login'), /unavailable/)
})
