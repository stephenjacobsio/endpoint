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
const initial=await api('workspace')
const workspace=initial.workspace
assert.equal(workspace.collections[0].name,'JSONPlaceholder')
assert.equal(workspace.environments[0].baseUrl,undefined)
assert.deepEqual(workspace.environments[0].variables,[{name:'baseUrl',value:'https://jsonplaceholder.typicode.com'}])
assert.deepEqual(new Set(workspace.requests.map(request=>request.method)),new Set(['GET','POST','PUT','PATCH','DELETE']))
assert(workspace.requests.every(request=>request.url.startsWith('{{baseUrl}}/posts')))

// Regression: previously saved defaults migrate, but customized requests and
// environments are never overwritten. The old field is accepted only on input.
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
assert.equal(migrated.requests.find(request=>request.id==='shops').url,'{{baseUrl}}/posts')
assert.deepEqual(migrated.requests.find(request=>request.id==='update'),legacy.requests[2])
assert.equal(migrated.environments.find(environment=>environment.id==='local').variables[0].value,'https://jsonplaceholder.typicode.com')
assert.deepEqual(migrated.environments.find(environment=>environment.id==='staging').variables,[{name:'baseUrl',value:'https://custom.invalid'}])
assert(migrated.environments.find(environment=>environment.id==='production').variables.some(variable=>variable.name==='postId'&&variable.value==='7'))
assert(migrated.environments.every(environment=>environment.baseUrl===undefined))

for(const [method,url,headers] of [
  ['GET','https://example.com/',[]],
  ['GET','http://jsonplaceholder.typicode.com/posts',[]],
  ['GET','https://jsonplaceholder.typicode.com:444/posts',[]],
  ['GET','http://127.0.0.1:5000/posts',[]],
  ['GET','https://jsonplaceholder.typicode.com/admin',[]],
  ['GET','https://jsonplaceholder.typicode.com/posts',[{key:'Authorization',value:'secret',enabled:true}]]
]) await api('rest/execute','POST',{method,url,headers,timeoutSeconds:15},400)
await api('rest/runs','POST',{request:{method:'GET',url:'https://example.com',headers:[],timeoutSeconds:15},count:1,intervalSeconds:1},400)

// Public MCP starts empty, accepts private config saves, but does not make network calls.
const config=await api('mcp/servers')
assert.deepEqual(config.servers,[])
const custom={id:'custom-server',name:'My config',url:'https://example.invalid/mcp',headers:[]}
const saved=await api('mcp/servers','PUT',{revision:config.revision,servers:[
  {id:'local-mcp-demo',name:'Public MCP Demo (simulated)',url:'https://api.example.test/mcp',headers:[]},custom
]})
assert.deepEqual(saved.servers,[custom])
const denied=await api('mcp/connect','POST',{serverId:custom.id},403)
assert.match(denied.error,/disabled/)
await api('mcp/connections/not-real/tools/call','POST',{name:'test',arguments:{},confirmed:true},403)
await api('mcp/connections/not-real/resources/read','POST',{uri:'https://example.invalid'},403)
await api('mcp/connections/not-real/prompts/get','POST',{name:'test',arguments:{}},403)
console.log('PASS: public signup, migrated JSONPlaceholder defaults, custom environment/request preservation, blocked external REST/runner and disabled MCP')
