import assert from 'node:assert/strict'
const base = process.env.ENDPOINT_TEST_URL || 'http://127.0.0.1:5081'
let session
async function api(path, method='GET', body, expected=200, workspaceId) {
  const headers={Accept:'application/json'}
  if (session) headers.Cookie=session
  if (workspaceId) headers['X-Endpoint-Workspace']=workspaceId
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
const initial=await api('workspace')
const empty={collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null}
assert.deepEqual(initial.workspace,empty)
const extra=await api('workspaces','POST',{name:'Empty project'})
assert.deepEqual((await api('workspace','GET',undefined,200,extra.id)).workspace,empty)
await api('workspaces/'+extra.id,'DELETE')

// Regression: user-saved documents, including old sample-shaped data, must
// not be replaced. Only the legacy base URL field is normalized.
const request=(id,name,method,url,body,query=[])=>({
  id,collectionId:'coffee-api',folderId:null,name,method,url,body,query,
  headers:[{key:'Accept',value:'application/json',enabled:true}],timeoutSeconds:15,language:'json'
})
const legacy = {
  collections:[{id:'coffee-api',name:'Coffee API'}],folders:[],
  requests:[
    request('shops','Coffee shops','GET','{{baseUrl}}/api/shops',null,[{key:'limit',value:'10',enabled:true},{key:'page',value:'1',enabled:true}]),
    request('create','Create shop','POST','{{baseUrl}}/api/shops','{\n  "name": "CafeLatte",\n  "city": "Valencia",\n  "open": true\n}'),
    request('update','My custom draft','PUT','{{baseUrl}}/my-custom-route','{"custom":true}'),
    request('delete','Delete shop','DELETE','{{baseUrl}}/api/shops/1',null)
  ],
  environments:[
    {id:'local',name:'Demo',baseUrl:'https://api.example.test',variables:[]},
    {id:'staging',name:'Staging',baseUrl:'https://legacy.invalid',variables:[{name:'baseUrl',value:'https://custom.invalid'}]},
    {id:'production',name:'Production',baseUrl:'https://api.example.test',variables:[{name:'postId',value:'7'}]}
  ],
  selectedEnvironmentId:'local'
}
const migrated=(await api('workspace','PUT',{revision:initial.revision,workspace:legacy})).workspace
assert.deepEqual(migrated.collections,legacy.collections)
assert.deepEqual(migrated.requests,legacy.requests)
assert.deepEqual(migrated.requests.find(request=>request.id==='update'),legacy.requests[2])
assert.equal(migrated.environments.find(environment=>environment.id==='local').variables[0].value,'https://api.example.test')
assert.deepEqual(migrated.environments.find(environment=>environment.id==='staging').variables,[{name:'baseUrl',value:'https://custom.invalid'}])
assert(migrated.environments.find(environment=>environment.id==='production').variables.some(variable=>variable.name==='postId'&&variable.value==='7'))
assert(migrated.environments.every(environment=>environment.baseUrl===undefined))
assert.deepEqual((await api('workspace')).workspace,migrated)

for(const [method,url,headers] of [
  ['GET','https://example.com/',[]],
  ['GET','http://jsonplaceholder.typicode.com/posts',[]],
  ['GET','https://jsonplaceholder.typicode.com:444/posts',[]],
  ['GET','http://127.0.0.1:5000/posts',[]],
  ['GET','https://jsonplaceholder.typicode.com/admin',[]],
  ['GET','https://jsonplaceholder.typicode.com/posts',[{key:'Authorization',value:'secret',enabled:true}]]
]) await api('rest/execute','POST',{method,url,headers,timeoutSeconds:15},400)
await api('rest/runs','POST',{request:{method:'GET',url:'https://example.com',headers:[],timeoutSeconds:15},count:1,intervalSeconds:1},400)

// The public GraphQL allowlist must protect the authenticated API even if the
// caller bypasses UI buttons. CI deliberately does not contact public services.
const graphUrl='https://countries.trevorblades.com/graphql'
const graph=(query,extra={})=>({method:'POST',url:graphUrl,headers:[{key:'Content-Type',value:'application/json',enabled:true}],body:JSON.stringify({query}),timeoutSeconds:15,...extra})
for (const request of [
  graph('mutation { edit }'),graph('subscription { updates }'),
  graph('query One { __typename } query Two { __typename }'),
  graph('{ __schema { types { name } } }'),
  graph('{ countries { name } }',{url:graphUrl+'?token=secret'}),
  graph('{ countries { name } }',{url:'https://countries.trevorblades.com/'}),
  graph('{ countries { name } }',{headers:[{key:'Authorization',value:'secret',enabled:true}]}),
  graph('{ countries { languages { name } } }')
]) await api('rest/execute','POST',request,400)
await api('rest/runs','POST',{request:graph('{ country(code:"US") { name } }'),count:1,intervalSeconds:1,confirmNonIdempotent:true},400)

// Removed protocol routes must not be exposed in public demo mode.
await api('mcp/servers','GET',undefined,404)
await api('mcp/connect','POST',{serverId:'removed'},404)
console.log('PASS: blank public signup and new workspace, saved environment/request preservation, blocked external REST/runner and unsafe GraphQL operations, removed routes return 404')
