import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source = await readFile(new URL('../src/features/rest/rest-api.ts', import.meta.url), 'utf8')
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
const {resolveRequestUrl, executeRequest, startRun, getRun, cancelRun, requiresRepeatConfirmation, durationUpperBound, latencyStats, runIsActive}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
const req={method:'GET',url:'https://example.test/api',headers:[],body:null,timeoutSeconds:15}
const response={statusCode:200,statusText:'OK',elapsedMs:15.2,body:'{"ok":true}',headers:[{key:'Content-Type',value:'application/json'}],truncated:false}
const run={id:'test-run',state:'running',total:3,completed:1,succeeded:1,failed:0,startedAt:'2026-12-27T00:00:00Z',results:[{iteration:1,statusCode:200,elapsedMs:15}],lastResponse:response}
test('request URL accepts a resolved absolute URL, appends encoded enabled params and drops fragments',()=>{
  const url=resolveRequestUrl('https://example.test/api?old=1#ignore',[{key:'name',value:'Cafe & tea',enabled:true},{key:'skip',value:'0',enabled:false},{key:'name',value:'Second',enabled:true}])
  assert.equal(url,'https://example.test/api?old=1&name=Cafe+%26+tea&name=Second')
  for(const invalid of ['','javascript:alert(1)','https://name:pass@example.test','https://example.test/{{missing}}'])assert.throws(()=>resolveRequestUrl(invalid,[]))
})
test('REST execution posts only to same-origin backend with cookies and CSRF header',async t=>{
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'/api/rest/execute')
    assert.equal(options.credentials,'same-origin')
    assert.equal(options.headers['X-Endpoint-CSRF'],'1')
    assert.deepEqual(JSON.parse(options.body),req)
    return Response.json(response)
  })
  assert.deepEqual(await executeRequest(req),response)
})
test('runner starts, reads progress and explicitly cancels via server API',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'/api/rest/runs')
    assert.equal(options.method,'POST')
    assert.deepEqual(JSON.parse(options.body),{request:req,count:3,intervalSeconds:1,confirmNonIdempotent:false})
    return Response.json(run)
  })
  assert.deepEqual(await startRun(req,{count:3,intervalSeconds:1,confirmNonIdempotent:false}),run)
  fetch.mock.mockImplementation(async (url,options)=>{assert.equal(url,'/api/rest/runs/test-run');assert.equal(options.method,'GET');return Response.json(run)})
  assert.deepEqual(await getRun(run.id),run)
  fetch.mock.mockImplementation(async (url,options)=>{assert.equal(url,'/api/rest/runs/test-run');assert.equal(options.method,'DELETE');assert.equal(options.headers['X-Endpoint-CSRF'],'1');assert.deepEqual(JSON.parse(options.body),{});return Response.json({...run,state:'cancelled',finishedAt:'2026-12-27T00:00:01Z'})})
  assert.equal((await cancelRun(run.id)).state,'cancelled')
})
test('runner confirms repeat modifications, tracks bounded duration and computes real latency stats',()=>{
  for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal(requiresRepeatConfirmation(method),true)
  for(const method of ['GET','HEAD','OPTIONS'])assert.equal(requiresRepeatConfirmation(method),false)
  assert.equal(durationUpperBound(3,2,15),49)
  assert.deepEqual(latencyStats([{iteration:1,elapsedMs:10},{iteration:2,elapsedMs:30}]),{average:20,min:10,p95:30,max:30})
  assert.equal(latencyStats([]),null)
  assert.equal(runIsActive(run),true)
  assert.equal(runIsActive({...run,state:'cancelled'}),true)
  assert.equal(runIsActive({...run,state:'cancelled',finishedAt:'done'}),false)
  assert.equal(runIsActive({...run,state:'completed'}),false)
})
test('transport and policy errors are displayed, not replaced with fake success',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({error:'Destination not allowed.'},{status:400}))
  await assert.rejects(executeRequest(req),/Destination not allowed/)
  fetch.mock.mockImplementation(async()=>Response.json({...response,statusCode:0,statusText:'Network error',body:'',error:'Timed out.'}))
  assert.equal((await executeRequest(req)).error,'Timed out.')
  fetch.mock.mockImplementation(async()=>new Response('<html/>',{headers:{'Content-Type':'text/html'}}))
  await assert.rejects(executeRequest(req),/not available/)
})
test('p95 uses nearest rank for small and unsorted samples',()=>{
  const prices=Array.from({length:20},(_,i)=>({iteration:i+1,elapsedMs:20-i}))
  assert.deepEqual(latencyStats(prices),{average:10.5,min:1,p95:19,max:20})
  assert.equal(latencyStats([{iteration:1,elapsedMs:42}]).p95,42)
})

test('REST request and runner calls retain the captured workspace ID', async t=>{
  const workspace='00000000-0000-0000-0000-000000000001'
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.headers['X-Endpoint-Workspace'],workspace)
    return Response.json(url.includes('/runs') ? run : response)
  })
  await executeRequest(req,workspace)
  await startRun(req,{count:3,intervalSeconds:1,confirmNonIdempotent:false},workspace)
  await getRun(run.id,workspace)
  await cancelRun(run.id,workspace)
})
test('single request cancellation reaches the fetch transport',async t=>{
  const controller=new AbortController()
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
    controller.abort()
    assert.equal(options.signal.aborted,true)
    throw new DOMException('aborted','AbortError')
  })
  await assert.rejects(executeRequest(req,undefined,controller.signal),{name:'AbortError'})
})
