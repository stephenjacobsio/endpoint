import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
async function mod(name){
  const source=await readFile(new URL('../src/features/rest/'+name+'.ts',import.meta.url),'utf8')
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
  return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
}
const {applyRequestAuth}=await mod('request-auth')
const {parseKeyValues,serializeKeyValues}=await mod('bulk-edit')
const {codeRequest,generateRequestCode}=await mod('request-code')
const {evaluateAssertions}=await mod('assertions')
const resolve=s=>s.replaceAll('{{token}}','unit-test-credential')
const row=(key,value,enabled=true)=>({key,value,enabled})
test('authorization is resolved only for send and never mutates saved headers',()=>{
  const original=[row('Accept','application/json')]
  assert.deepEqual(applyRequestAuth({type:'bearer',value:'{{token}}'},original,[],resolve).headers,[...original,row('Authorization','Bearer unit-test-credential')])
  assert.equal(original.length,1)
  assert.equal(applyRequestAuth({type:'basic',username:'élève',value:'secret'},[],[],resolve).headers[0].value,'Basic '+Buffer.from('élève:secret').toString('base64'))
  assert.deepEqual(applyRequestAuth({type:'apiKey',key:'client-id',value:'{{token}}',location:'query'},[],[],resolve).query,[row('client-id','unit-test-credential')])
  assert.deepEqual(applyRequestAuth({type:'apiKey',key:'X-API-Key',value:'key'},[],[],resolve).headers,[row('X-API-Key','key')])
  assert.throws(()=>applyRequestAuth({type:'bearer',value:'a'},[row('authorization','old')],[],resolve),/conflicts/)
  assert.throws(()=>applyRequestAuth({type:'bearer',value:'a'},[],[],resolve,true),/self-hosted/)
  assert.throws(()=>applyRequestAuth({type:'basic',username:'bad:name',value:'value'},[],[],resolve),/username/)
  assert.throws(()=>applyRequestAuth({type:'apiKey',key:'invalid header',value:'value'},[],[],resolve),/Invalid/)
})
test('bulk editing round trips duplicates, disabled rows, spaces, empty values, and colons',()=>{
  const rows=[row('Accept','application/json'),row('X-Date','12:34:56',false),row('x',''),row('x','  leading')]
  assert.deepEqual(parseKeyValues(serializeKeyValues(rows)),rows)
  assert.throws(()=>parseKeyValues('malformed'),/Line 1/)
  assert.throws(()=>parseKeyValues(Array(51).fill('key: value').join('\n')),/50/)
  assert.throws(()=>serializeKeyValues([row('X-Test','line1\nline2')]),/safely/)
})
const request={method:'POST',url:'https://postman-echo.com/private-path?key=private-query',headers:[row('Authorization','Bearer secret-token'),row('Content-Type','application/json'),row('Custom','hidden-value'),row('Not-Sent','no',false)],body:'{"password":"private-body"}',timeoutSeconds:15}
test('code defaults to placeholders and actual mode supports four languages',()=>{
  for(const language of ['curl','javascript','csharp','python']){
    const template=generateRequestCode(codeRequest(request,false),language)
    for(const value of ['private-path','private-query','secret-token','hidden-value','private-body','Not-Sent'])assert.ok(!template.includes(value),language+': '+value)
    const actual=generateRequestCode(codeRequest(request,true),language)
    assert.ok(actual.includes('postman-echo.com/private-path?key=private-query'))
    assert.ok(actual.includes('Bearer secret-token'))
    assert.ok(!actual.includes('Not-Sent'))
  }
})
test('curl values are single-quoted including apostrophes',()=>{
  const code=generateRequestCode({...request,body:"don't"},'curl')
  assert.ok(code.includes("'don'\\''t'"))
})
test('tests evaluate real responses accurately including failures, truncated bodies and hidden headers',()=>{
  const response={statusCode:201,statusText:'Created',elapsedMs:10,body:'{"item":{"id":4},"a/b":{"~":true}}',headers:[{key:'Content-Type',value:'application/json'},{key:'Set-Cookie',value:'[redacted]'}],truncated:false}
  const assertions=[
    {type:'status',key:'',expected:'201'},{type:'time',key:'',expected:'10'},
    {type:'header',key:'content-type',expected:'json'},{type:'body',key:'',expected:'item'},
    {type:'json',key:'/item/id',expected:'4'},{type:'json',key:'/a~1b/~0',expected:'true'},
    {type:'status',key:'',expected:'200'},{type:'header',key:'Set-Cookie',expected:'redacted'},
    {type:'json',key:'/constructor',expected:'null'},{type:'json',key:'/item/id',expected:'"4"'}]
  assert.deepEqual(evaluateAssertions(assertions,response).map(x=>x.passed),[true,true,true,true,true,true,false,false,false,false])
  assert.equal(evaluateAssertions([assertions[3]],{...response,truncated:true})[0].passed,false)
  assert.equal(evaluateAssertions([assertions[0]],{...response,statusCode:0,error:'timeout'})[0].passed,false)
})
const {orderedSelection,runDelay}=await mod('collection-run')
test('collection selection retains user-chosen request order and delays can be cancelled',async()=>{
  const items=[{id:'b'},{id:'a'},{id:'c'}]
  assert.deepEqual(orderedSelection(items,new Set(['a','b'])).map(x=>x.id),['b','a'])
  const controller=new AbortController()
  const delay=runDelay(1000,controller.signal)
  controller.abort()
  await assert.rejects(delay,{name:'AbortError'})
})
