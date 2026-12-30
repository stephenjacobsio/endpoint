import assert from 'node:assert/strict'
const base = process.env.ENDPOINT_TEST_URL || 'http://127.0.0.1:5081'
let session
async function api(path, method='GET', body, expected=200) {
  const headers={Accept:'application/json'}
  if (session) headers.Cookie=session
  if(method!=='GET'){
    headers['Content-Type']='application/json';headers['X-Endpoint-CSRF']='1'
  }
  const response=await fetch(base+'/api/'+path,{method,headers,...(method==='GET'?{}:{body:JSON.stringify(body??{})})})
  assert.equal(response.status,expected,method+' '+path)
  const cookie=response.headers.getSetCookie().find(value=>value.startsWith('Endpoint.Session='))
  if(cookie){assert.match(cookie,/;\s*secure\b/i);session=cookie.split(';',1)[0]}
  return response.json().catch(()=>null)
}
const status=await api('auth/status')
assert.equal(status.publicDemo,true)
await api('auth/signup','POST',{username:'demo-fixture',password:'test-only-password'})
const workspace=await api('workspace')
assert.equal(workspace.workspace.environments[0].baseUrl,'https://api.example.test')
const result=await api('rest/execute','POST',{method:'GET',url:'https://api.example.test/api/shops',headers:[],timeoutSeconds:15})
assert.equal(result.statusCode,200)
assert.ok(result.headers.some(h=>h.key==='X-Endpoint-Demo'&&h.value==='simulated'))
await api('rest/execute','POST',{method:'GET',url:'https://example.com/',headers:[],timeoutSeconds:15},400)
const config=(await api('mcp/servers')).servers[0]
assert.equal(config.url,'https://api.example.test/mcp')
const connected=await api('mcp/connect','POST',{serverId:config.id})
assert.equal(connected.serverName,'Coffee API (simulated)')
const tool=await api('mcp/connections/'+connected.connectionId+'/tools/call','POST',{name:'list_shops',arguments:{},confirmed:true})
assert.equal(tool.isError,false)
console.log('PASS: public demo HTTPS cookie, local-only REST/MCP fixture and blocked external execution')
