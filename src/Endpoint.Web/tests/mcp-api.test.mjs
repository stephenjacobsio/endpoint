import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/features/mcp/mcp-api.ts',import.meta.url),'utf8')
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
const api=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
const server={id:'demo',name:'Demo',url:'http://localhost:5001/mcp',headers:[]}
const connection={connectionId:'a-connection',serverName:'Demo',serverVersion:'1.0',protocolVersion:'2025-11-25',capabilities:{tools:{}},tools:[{name:'echo',inputSchema:{type:'object'}}],resources:[{uri:'demo://resource',name:'resource'}],prompts:[{name:'sample'}]}
function checkMutation(options,method){
  assert.equal(options.method,method)
  assert.equal(options.credentials,'same-origin')
  assert.equal(options.headers['X-Endpoint-CSRF'],'1')
}
test('MCP configurations load and save with revision, cookies and CSRF',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'/api/mcp/servers');assert.equal(options.method,'GET');assert.equal(options.credentials,'same-origin')
    return Response.json({revision:1,servers:[server]})
  })
  assert.equal((await api.loadServers()).revision,1)
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/mcp/servers');checkMutation(options,'PUT');assert.deepEqual(JSON.parse(options.body),{revision:1,servers:[server]});return Response.json({revision:2,servers:[server]})})
  assert.equal((await api.saveServers({revision:1,servers:[server]})).revision,2)
  fetch.mock.mockImplementation(async()=>Response.json({error:'changed elsewhere'},{status:409}))
  await assert.rejects(api.saveServers({revision:1,servers:[server]}),cause=>cause.status===409)
})
test('connect sends only a saved server identifier; SDK discovery response must be valid',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'/api/mcp/connect');checkMutation(options,'POST');assert.deepEqual(JSON.parse(options.body),{serverId:'demo'});return Response.json(connection)})
  assert.deepEqual(await api.connectServer('demo'),connection)
  fetch.mock.mockImplementation(async()=>Response.json({connectionId:'invalid'}))
  await assert.rejects(api.connectServer('demo'),/Invalid MCP discovery/)
})
test('tool calls are never sent without explicit confirmation and carry exact reviewed arguments',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls++;assert.equal(url,'/api/mcp/connections/a-connection/tools/call');checkMutation(options,'POST');assert.deepEqual(JSON.parse(options.body),{name:'echo',arguments:{message:'Hello'},confirmed:true});return Response.json({content:[{type:'text',text:'Hello'}],isError:false,truncated:false})})
  assert.throws(()=>api.callTool('a-connection','echo',{message:'Hello'},false),/confirmation/)
  assert.equal(calls,0)
  assert.deepEqual((await api.callTool('a-connection','echo',{message:'Hello'},true)).content,[{type:'text',text:'Hello'}])
  assert.equal(calls,1)
})
test('resources and prompts are explicit same-origin operations; protocol logs are metadata-only GET',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{checkMutation(options,'POST');assert.equal(url,'/api/mcp/connections/a-connection/resources/read');assert.deepEqual(JSON.parse(options.body),{uri:'demo://resource'});return Response.json({content:'<script>not executed</script>'})})
  assert.equal((await api.readResource('a-connection','demo://resource')).content,'<script>not executed</script>')
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/mcp/connections/a-connection/prompts/get');checkMutation(options,'POST');assert.deepEqual(JSON.parse(options.body),{name:'sample',arguments:{topic:'coffee'}});return Response.json({content:[{role:'user',content:{type:'text',text:'coffee'}}]})})
  assert.equal((await api.getPrompt('a-connection','sample',{topic:'coffee'})).content[0].role,'user')
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/mcp/connections/a-connection/logs');assert.equal(options.method,'GET');return Response.json({entries:[{id:'1',operation:'tools/call',status:'ok',elapsedMs:2,createdAt:'2026-12-27T00:00:00Z'}]})})
  assert.equal((await api.loadLogs('a-connection')).entries[0].operation,'tools/call')
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/mcp/connections/a-connection');checkMutation(options,'DELETE');assert.deepEqual(JSON.parse(options.body),{});return Response.json({disconnected:true})})
  assert.equal((await api.disconnectServer('a-connection')).disconnected,true)
})
test('JSON argument validation bounds malformed, non-object and oversized request payloads',()=>{
  assert.deepEqual(api.parseArguments('{"message":"hello"}'),{message:'hello'})
  for(const invalid of ['null','[]','42','{"bad":}','"text"'])assert.throws(()=>api.parseArguments(invalid))
  assert.throws(()=>api.parseArguments(JSON.stringify({text:'x'.repeat(33000)})),/32 KiB/)
  assert.throws(()=>api.parseArguments(JSON.stringify(Object.fromEntries(Array.from({length:101},(_,i)=>['k'+i,i])))),/100 properties/)
})
test('MCP inspector uses text rendering and a reviewed explicit tool call',async()=>{
  const inspector=await readFile(new URL('../src/features/mcp/McpInspector.tsx',import.meta.url),'utf8')
  assert.match(inspector,/aria-label="Confirm MCP tool call"/)
  assert.match(inspector,/callTool\(connection.connectionId,invocation.name,invocation.args,true,workspaceId\)/)
  assert.doesNotMatch(inspector,/dangerouslySetInnerHTML|<iframe|<img/)
  assert.match(inspector,/Untrusted server output/)
})

test('MCP calls retain the selected workspace ID', async t=>{
  const expected='00000000-0000-0000-0000-000000000001'
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.headers['X-Endpoint-Workspace'],expected)
    return Response.json(url.includes('/logs')?{entries:[]}:{revision:1,servers:[]})
  })
  await api.loadServers(undefined,expected)
  await api.saveServers({revision:1,servers:[]},expected)
  await api.loadLogs('connection',undefined,expected)
})
