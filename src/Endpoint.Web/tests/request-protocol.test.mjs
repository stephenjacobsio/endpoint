import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'

const compile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}}).outputText
const dataUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64')
const graphSource=await readFile(new URL('../src/features/graphql/graphql-request.ts',import.meta.url),'utf8')
const graphUrl=dataUrl(compile(graphSource))
const source=await readFile(new URL('../src/features/graphql/request-protocol.ts',import.meta.url),'utf8')
const {newProtocolDraft,protocolOf,changeProtocol}=await import(dataUrl(compile(source).replace("'./graphql-request'",JSON.stringify(graphUrl))))
const {readGraphQlDraft}=await import(graphUrl)

test('new protocol choices remain blank; GraphQL defaults to POST',()=>{
  const rest=newProtocolDraft('rest'),graph=newProtocolDraft('graphql')
  assert.deepEqual(rest,{language:'json',method:'GET',body:''})
  assert.equal(protocolOf(rest),'rest');assert.equal(protocolOf(graph),'graphql')
  assert.equal(graph.method,'POST');assert.deepEqual(readGraphQlDraft(graph.body),{query:'',variables:'',operationName:''})
})
test('switching preserves GraphQL data and prompts before replacing unrelated REST body',()=>{
  const graphBody=JSON.stringify({query:'query Data {item}',variables:{id:1},operationName:'Data'})
  const graph=changeProtocol({method:'POST',language:'json',body:graphBody},'graphql')
  assert.equal(graph.requiresConfirmation,false)
  assert.deepEqual(JSON.parse(graph.patch.body),{query:'query Data {item}',variables:'{\n  "id": 1\n}',operationName:'Data'})
  const rest=changeProtocol(graph.patch,'rest')
  assert.deepEqual(JSON.parse(rest.patch.body),JSON.parse(graphBody))
  assert.equal(changeProtocol({method:'POST',language:'json',body:'{"name":"outside GraphQL"}'},'graphql').requiresConfirmation,true)
  assert.equal(changeProtocol({method:'POST',language:'json',body:'{"query":"text","other":1}'},'graphql').requiresConfirmation,true)
  assert.equal(changeProtocol({method:'GET',language:'json',body:''},'graphql').requiresConfirmation,false)
  assert.deepEqual(changeProtocol({method:'POST',language:'graphql',body:graphBody},'graphql').patch,{})
})
test('unfinished GraphQL draft survives switching back and forth',()=>{
  const body=JSON.stringify({query:'{ item }',variables:'{"id":',operationName:''})
  const rest=changeProtocol({method:'POST',language:'graphql',body},'rest')
  assert.equal(rest.patch.body,body)
  const graph=changeProtocol(rest.patch,'graphql')
  assert.equal(graph.requiresConfirmation,false)
  assert.equal(readGraphQlDraft(graph.patch.body).variables,'{"id":')
})
test('protocol choices are visible at request creation and in the editor',async()=>{
  const app=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8')
  assert.match(app,/aria-label="Request protocol"/)
  assert.match(app,/>REST request<\/button>/)
  assert.match(app,/>GraphQL request<\/button>/)
  assert.match(app,/RequestProtocolDialog/)
  assert.match(app,/aria-pressed=\{draft.language==='graphql'\}/)
})
