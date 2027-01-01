import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/features/graphql/graphql-request.ts',import.meta.url),'utf8')
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
const {readGraphQlDraft,writeGraphQlDraft,emptyGraphQlDraft,graphQlPayload,graphQlRequest}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
const identity=x=>x
test('blank draft is empty and unfinished variable text survives saving',()=>{
  assert.deepEqual(readGraphQlDraft(),emptyGraphQlDraft())
  const draft={query:'query Read { item }',variables:'{ "id":',operationName:'Read'}
  assert.deepEqual(readGraphQlDraft(writeGraphQlDraft(draft)),draft)
  assert.throws(()=>graphQlPayload(draft,identity),/valid JSON/)
})
test('query and mutation are serialized with resolved variables and selected operation',()=>{
  const resolve=x=>x.replace('{{id}}','42')
  const draft={query:'mutation Edit($id: ID!) { edit(id: $id) { id } }',variables:'{"id":{{id}}}',operationName:'Edit'}
  assert.deepEqual(JSON.parse(graphQlPayload(draft,resolve)),{query:draft.query,variables:{id:42},operationName:'Edit'})
  assert.deepEqual(JSON.parse(graphQlPayload({query:'{ name }',variables:'',operationName:''},identity)),{query:'{ name }',variables:{}})
})
test('invalid GraphQL drafts cannot execute',()=>{
  for(const variables of ['null','[]','true','1','"string"'])assert.throws(()=>graphQlPayload({query:'{ item }',operationName:'',variables},identity),/JSON object/)
  assert.throws(()=>graphQlPayload(emptyGraphQlDraft(),identity),/Enter a GraphQL/)
  assert.throws(()=>graphQlPayload({query:'{ item }',variables:'',operationName:'bad name'},identity),/valid GraphQL name/)
})
test('explicit schema inspection ignores unfinished draft without mutating it',()=>{
  const draft={query:'',variables:'[',operationName:'bad name'}
  const result=JSON.parse(graphQlPayload(draft,identity,true))
  assert.match(result.query,/__schema/)
  assert.match(result.query,/mutationType/)
  assert.equal(result.operationName,'EndpointSchema')
  assert.deepEqual(draft,{query:'',variables:'[',operationName:'bad name'})
})
test('GraphQL uses JSON POST and preserves user authorization and accept headers',()=>{
  const req={method:'GET',url:'http://localhost/graphql',headers:[{key:'content-type',value:'text/plain',enabled:true},{key:'Authorization',value:'Bearer test',enabled:true},{key:'Accept',value:'application/json',enabled:true}],body:null,timeoutSeconds:8}
  const result=graphQlRequest(req,'{}')
  assert.equal(result.method,'POST')
  assert.deepEqual(result.headers,[req.headers[1],req.headers[2],{key:'Content-Type',value:'application/json',enabled:true}])
  assert.equal(result.timeoutSeconds,8)
  assert.equal(req.method,'GET')
  assert.equal(graphQlRequest({...req,headers:[]},'{}').headers[1].value,'application/graphql-response+json, application/json')
})

test('schema inspection uses the exact read-only public policy operation',async()=>{
  const policy=await readFile(new URL('../../Endpoint.Api/Demo/DemoGraphQlPolicy.cs',import.meta.url),'utf8')
  const permitted=policy.match(/SchemaQuery = "([^"]+)";/)?.[1]
  assert.ok(permitted)
  assert.equal(JSON.parse(graphQlPayload(readGraphQlDraft(null),v=>v,true,true)).query,permitted)
})
