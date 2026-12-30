import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
const base = process.env.ENDPOINT_TEST_URL || 'http://127.0.0.1:5080'
const password = 'test-only-password'
const username = 'mfa-ci-user'
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function code(secret, step) {
  let value = 0, bits = 0
  const bytes = []
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5
    if (bits >= 8) { bits -= 8; bytes.push((value >> bits) & 255) }
  }
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest()
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0')
}

async function api(path, { cookie, body, status = 200 } = {}) {
  const response = await fetch(base + '/api/' + path, {
    method: body ? 'POST' : 'GET', headers: {
      Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json', 'X-Endpoint-CSRF': '1' } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000),
  })
  assert.equal(response.status, status, path)
  return { cookie: response.headers.getSetCookie().find(v => v.startsWith('Endpoint.Session='))?.split(';', 1)[0], data: await response.json().catch(() => null) }
}

const owner = await api('auth/signup', { body: { username, password } })
const old = (await api('auth/login', {body:{username,password}})).cookie
assert.ok(owner.cookie && old)
assert.equal((await api('auth/mfa/status',{cookie:owner.cookie})).data.enabled,false)
await api('auth/mfa/setup', { cookie:owner.cookie, body:{password:'incorrect'},status:401 })
const setup=(await api('auth/mfa/setup',{cookie:owner.cookie,body:{password}})).data
assert.match(setup.secret, /^[A-Z2-7]{32}$/)
assert.match(setup.uri, /^otpauth:\/\/totp\//)
const step=Math.floor(Date.now()/30000)
const setupCode=code(setup.secret,step)
const nextCode=code(setup.secret,step+1)
const enabled=await api('auth/mfa/enable',{cookie:owner.cookie,body:{password,enrollment:setup.enrollment,code:setupCode}})
assert.equal(enabled.data.recoveryCodes.length,10)
assert.equal(new Set(enabled.data.recoveryCodes).size,10)
assert.ok(enabled.cookie)
await api('preferences',{cookie:old,status:401})
await api('auth/mfa/status',{cookie:enabled.cookie})
const required=await api('auth/login',{body:{username,password},status:401})
assert.equal(required.data.code,'two_factor_required')
assert.equal(required.cookie,undefined)
await api('preferences',{status:401})
// Setup's code is already used; verification must reject it.
await api('auth/login',{body:{username,password,secondFactor:setupCode},status:401})
const fresh=await api('auth/login',{body:{username,password,secondFactor:nextCode}})
assert.ok(fresh.cookie)
const recovery=await api('auth/login',{body:{username,password,secondFactor:enabled.data.recoveryCodes[0]}})
assert.ok(recovery.cookie)
await api('auth/login',{body:{username,password,secondFactor:enabled.data.recoveryCodes[0]},status:401})
assert.equal((await api('auth/mfa/status',{cookie:recovery.cookie})).data.recoveryCodesRemaining,9)
await api('auth/mfa/disable',{cookie:recovery.cookie,body:{password:'wrong',code:enabled.data.recoveryCodes[1]},status:401})
const disabled=await api('auth/mfa/disable',{cookie:recovery.cookie,body:{password,code:enabled.data.recoveryCodes[1]}})
assert.equal(disabled.data.enabled,false)
assert.ok(disabled.cookie)
await api('preferences',{cookie:recovery.cookie,status:401})
assert.equal((await api('auth/mfa/status',{cookie:disabled.cookie})).data.recoveryCodesRemaining,0)
const after=await api('auth/login',{body:{username,password}})
assert.ok(after.cookie)
console.log('PASS: enrollment, password confirmation, old-session invalidation, TOTP challenge, replay rejection, one-use recovery, disable, password-only sign-in')
