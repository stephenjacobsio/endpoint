import assert from 'node:assert/strict'
import http from 'node:http'
import { startMcpFixture } from './mcp-fixture.mjs'

const base = process.env.ENDPOINT_TEST_URL || 'http://127.0.0.1:5080'
const password = 'test-only-password'
async function call(path, {cookie, workspace, method='GET', body, status=200}={}) {
  const headers={Accept:'application/json'}
  if(cookie)headers.Cookie=cookie
  if(workspace)headers['X-Endpoint-Workspace']=workspace
  if(method!=='GET')Object.assign(headers,{'Content-Type':'application/json','X-Endpoint-CSRF':'1'})
  const response=await fetch(base+'/api/'+path,{method,headers,signal:AbortSignal.timeout(15000),...(method==='GET'?{}:{body:JSON.stringify(body??{})})})
  const data=await response.json().catch(()=>null)
  assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data))
  return {data,session:response.headers.getSetCookie().find(value=>value.startsWith('Endpoint.Session='))?.split(';',1)[0]}
}
const named='ci-workspace-isolation'
const marker='Workspace scoped saved request'
const login=async ()=> (await call('auth/login',{method:'POST',body:{username:named,password}})).session
if(process.argv[2]==='read'){
  const cookie=await login()
  const list=(await call('workspaces',{cookie})).data
  const retained=list.find(w=>w.name==='Renamed workspace')
  assert.ok(retained)
  const workspace=(await call('workspace',{cookie,workspace:retained.id})).data.workspace
  assert.equal(workspace.requests[0].name,marker)
  assert.equal(workspace.environments[0].variables[0].value,'secret-only-here')
  assert.equal((await call('mcp/servers',{cookie,workspace:retained.id})).data.servers[0].name,'Workspace MCP')
  assert.ok((await call('history',{cookie,workspace:retained.id})).data.entries.length>0)
  assert.ok((await call('history',{cookie,workspace:list[0].id})).data.entries.length===0)
  console.log('PASS: named workspace and scoped records survived API restart')
  process.exit(0)
}
await call('workspaces',{status:401})
const cookie=(await call('auth/signup',{method:'POST',body:{username:named,password}})).session
const other=(await call('auth/login',{method:'POST',body:{username:'ci-owner',password}})).session
const first=(await call('workspaces',{cookie})).data[0]
await call('workspaces/'+first.id,{cookie,method:'DELETE',status:400})
const created=(await call('workspaces',{cookie,method:'POST',body:{name:'Second workspace'}})).data
await call('workspaces',{cookie,method:'POST',body:{name:'SECOND WORKSPACE'},status:400})
await call('workspaces/'+created.id,{cookie,method:'PUT',body:{name:'Renamed workspace'}})
const scoped={cookie,workspace:created.id}
const original=(await call('workspace',{cookie,workspace:first.id})).data
const draft=(await call('workspace',scoped)).data
assert.deepEqual(draft.workspace,{collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null})
draft.workspace.collections.push({id:'private',name:'Private collection'})
draft.workspace.requests.push({id:'request',collectionId:'private',folderId:null,name:marker,method:'GET',url:'http://localhost:5000/workspace',body:null,query:[],headers:[],timeoutSeconds:15,language:'json'})
draft.workspace.environments.push({id:'env',name:'Private env',variables:[{name:'token',value:'secret-only-here'}]})
draft.workspace.selectedEnvironmentId='env'
const saved=(await call('workspace',{...scoped,method:'PUT',body:draft})).data
assert.equal(saved.revision,2)
await call('workspace',{...scoped,method:'PUT',body:draft,status:409})
assert.deepEqual((await call('workspace',{cookie,workspace:first.id})).data,original)
assert.deepEqual((await call('workspace',{cookie})).data,original)
for(const path of ['workspace','history','mcp/servers'])await call(path,{cookie:other,workspace:created.id,status:404})
await call('workspaces/'+created.id,{cookie:other,method:'PUT',body:{name:'Unauthorized rename'},status:404})
await call('workspaces/'+created.id,{cookie:other,method:'DELETE',status:404})
await call('workspace',{cookie,workspace:'malformed',status:400})
const mcp=(await call('mcp/servers',scoped)).data
assert.deepEqual(mcp.servers,[])
mcp.servers.push({id:'test',name:'Workspace MCP',url:'http://localhost:5001/mcp',headers:[]})
await call('mcp/servers',{...scoped,method:'PUT',body:mcp})
assert.deepEqual((await call('mcp/servers',{cookie,workspace:first.id})).data.servers,[])

const restFixture=http.createServer((req,res)=>res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}'))
await new Promise(resolve=>restFixture.listen(5000,'127.0.0.1',resolve))
const fixture=await startMcpFixture({testMode:true})
try {
  const request={method:'GET',url:'http://127.0.0.1:5000/workspace',headers:[],body:null,timeoutSeconds:15}
  assert.equal((await call('rest/execute',{...scoped,method:'POST',body:request})).data.statusCode,200)
  await call('rest/execute',{cookie:other,workspace:created.id,method:'POST',body:request,status:404})
  assert.equal((await call('history',scoped)).data.entries.length,1)
  assert.equal((await call('history',{cookie,workspace:first.id})).data.entries.length,0)
  const run=(await call('rest/runs',{...scoped,method:'POST',body:{request,count:2,intervalSeconds:2,confirmNonIdempotent:false}})).data
  await call('rest/runs/'+run.id,{cookie,workspace:first.id,status:404})
  await call('rest/runs/'+run.id,{cookie,workspace:first.id,method:'DELETE',status:404})
  await call('rest/runs/'+run.id,scoped)
  await call('rest/runs/'+run.id,{...scoped,method:'DELETE'})
  const connection=(await call('mcp/connect',{...scoped,method:'POST',body:{serverId:'test'}})).data
  const path='mcp/connections/'+connection.connectionId
  const operation={name:'echo_message',arguments:{message:'scoped'},confirmed:true}
  await call(path+'/tools/call',{cookie,workspace:first.id,method:'POST',body:operation,status:404})
  await call(path+'/tools/call',{...scoped,method:'POST',body:operation})
  assert.equal((await call(path+'/logs',{cookie,workspace:first.id})).data.entries.length,0)
  assert.ok((await call(path+'/logs',scoped)).data.entries.length>=2)
  await call(path,{cookie,workspace:first.id,method:'DELETE',status:404})
  const discard=(await call('workspaces',{cookie,method:'POST',body:{name:'Delete me'}})).data
  await call('workspace',{cookie,workspace:discard.id})
  await call('mcp/servers',{cookie,workspace:discard.id})
  await call('workspaces/'+discard.id,{cookie,method:'DELETE'})
  await call('workspace',{cookie,workspace:discard.id,status:404})
  await call('mcp/servers',{cookie,workspace:discard.id,status:404})
  // Keep existing first and renamed workspaces for post-restart verification.
  assert.equal((await call('workspaces',{cookie})).data.length,2)
  await call(path,{...scoped,method:'DELETE'})
}finally{
  await fixture.stop()
  await new Promise(resolve=>restFixture.close(resolve))
}
console.log('PASS: named workspace CRUD, account/workspace isolation, revisions, REST history and runs, MCP discovery/operations/logs')
