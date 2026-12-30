import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
async function module(path){
  const source=await readFile(new URL(path,import.meta.url),'utf8')
  const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
  return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
}
const model=await module('../src/features/organization/workspace-model.ts')
const api=await module('../src/features/organization/workspace-api.ts')
const makeReq=(id,folderId)=>({id,collectionId:'coffee',folderId,name:id,method:'GET',url:'https://example.test',query:[],headers:[],timeoutSeconds:15,language:'json'})
const workspace={collections:[{id:'coffee',name:'Coffee API'},{id:'other',name:'Other'}],folders:[{id:'parent',name:'Parent',collectionId:'coffee'},{id:'nested',name:'Nested',collectionId:'coffee',parentFolderId:'parent'}],requests:[makeReq('first','parent'),makeReq('second','nested'),makeReq('root',null)],environments:[{id:'local',name:'Local',baseUrl:'https://example.test',variables:[]}],selectedEnvironmentId:'local'}
test('folder deletion cascades only through descendants and leaves independent requests',()=>{
  assert.equal(model.folderPath(workspace,'nested'),'Parent / Nested')
  const result=model.deleteItem(workspace,{kind:'folder',id:'parent'})
  assert.equal(result.folders.length,0)
  assert.deepEqual(result.requests.map(r=>r.id),['root'])
  assert.equal(workspace.folders.length,2)
  assert.equal(model.deleteItem(workspace,{kind:'collection',id:'coffee'}).collections[0].id,'other')
})
test('request moves validate collection/folder relationships and rename keeps content',()=>{
  const moved=model.moveRequest(workspace,'first',{collectionId:'other',folderId:null})
  assert.equal(moved.requests[0].collectionId,'other')
  assert.equal(moved.requests[0].folderId,null)
  assert.throws(()=>model.moveRequest(workspace,'first',{collectionId:'other',folderId:'nested'}),/destination/)
  const renamed=model.renameItem(workspace,{kind:'request',id:'first'},' Updated request ')
  assert.equal(renamed.requests[0].name,'Updated request')
  assert.equal(renamed.requests[0].url,workspace.requests[0].url)
})
test('selected import remaps all relationships without copying unselected requests or replacing existing IDs',()=>{
  let i=0
  const merged=model.mergeImportedWorkspace(workspace,workspace,new Set(['second']),new Set(),new Set(['local']),()=>`import-${++i}`)
  const imported=merged.requests.at(-1)
  assert.equal(merged.requests.length,workspace.requests.length+1)
  assert.notEqual(imported.id,'second')
  assert.equal(merged.collections.length,workspace.collections.length+1)
  assert.equal(merged.collections.at(-1).name,'Coffee API (2)')
  assert.equal(merged.environments.at(-1).name,'Local (2)')
  assert.equal(merged.folders.length,workspace.folders.length+2)
  const folder=merged.folders.find(f=>f.id===imported.folderId)
  const parent=merged.folders.find(f=>f.id===folder.parentFolderId)
  assert.equal(folder.name,'Nested')
  assert.equal(parent.name,'Parent')
  assert.equal(folder.collectionId,imported.collectionId)
  assert.equal(merged.selectedEnvironmentId,'local')
  assert.notEqual(merged.environments.at(-1).id,'local')
})
test('workspace Save uses explicit revisions, same-origin session and CSRF, handles conflicts',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'/api/workspace')
    assert.equal(options.credentials,'same-origin')
    assert.equal(options.method,'GET')
    return Response.json({revision:1,workspace})
  })
  assert.deepEqual(await api.loadWorkspace(),{revision:1,workspace})
  fetch.mock.mockImplementation(async(url,options)=>{
    assert.equal(url,'/api/workspace')
    assert.equal(options.method,'PUT')
    assert.equal(options.headers['X-Endpoint-CSRF'],'1')
    assert.deepEqual(JSON.parse(options.body),{revision:1,workspace})
    return Response.json({revision:2,workspace})
  })
  assert.equal((await api.saveWorkspace({revision:1,workspace})).revision,2)
  fetch.mock.mockImplementation(async()=>Response.json({error:'conflict'},{status:409}))
  await assert.rejects(api.saveWorkspace({revision:1,workspace}),cause=>cause.status===409&&/edits are still local/.test(cause.message))
})
test('workspace import preview and sanitized export are separate from save/history mutations',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'/api/workspace/import')
    assert.deepEqual(JSON.parse(options.body),{format:'postman',document:'{}'})
    assert.equal(options.headers['X-Endpoint-CSRF'],'1')
    return Response.json({workspace,warnings:['Credentials removed']})
  })
  assert.equal((await api.importWorkspace('postman','{}')).warnings[0],'Credentials removed')
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/workspace/export');assert.deepEqual(JSON.parse(options.body),{format:'openapi',workspace});return Response.json({document:'{}',warnings:[]})})
  assert.equal((await api.exportWorkspace('openapi',workspace)).document,'{}')
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/history');assert.equal(options.method,'GET');return Response.json({entries:[]})})
  assert.deepEqual(await api.loadHistory(),{entries:[]})
  fetch.mock.mockImplementation(async(url,options)=>{assert.equal(url,'/api/history');assert.equal(options.method,'DELETE');assert.deepEqual(JSON.parse(options.body),{});return Response.json({cleared:true})})
  await api.clearHistory()
})
test('export subset retains selected IDs and required ancestors only, with no mutation of source',()=>{
  const subset=model.selectWorkspaceSubset(workspace,new Set(['second']),new Set(),new Set())
  assert.deepEqual(subset.collections.map(c=>c.id),['coffee'])
  assert.deepEqual(subset.folders.map(f=>f.id),['parent','nested'])
  assert.deepEqual(subset.requests.map(r=>r.id),['second'])
  assert.deepEqual(subset.environments,[])
  assert.equal(subset.selectedEnvironmentId,null)
  assert.equal(workspace.requests.length,3)
  const full=model.selectWorkspaceSubset(workspace,new Set(workspace.requests.map(r=>r.id)),new Set(workspace.collections.map(c=>c.id)),new Set(['local']))
  assert.deepEqual(full,workspace)
  assert.deepEqual(model.selectWorkspaceSubset(workspace,new Set(),new Set(),new Set()),model.emptyWorkspace())
})

test('indexed workspace tree preserves input order, collection scope, and parent relationships',()=>{
  const index=model.workspaceIndex(workspace.folders,workspace.requests)
  assert.deepEqual(index.childFolders('coffee').map(f=>f.id),['parent'])
  assert.deepEqual(index.childFolders('coffee','parent').map(f=>f.id),['nested'])
  assert.deepEqual(index.childRequests('coffee','nested').map(r=>r.id),['second'])
  assert.deepEqual(index.childRequests('coffee').map(r=>r.id),['root'])
  assert.deepEqual(index.childFolders('other','parent'),[])
  assert.deepEqual(index.childRequests('other','nested'),[])
})
test('iterative descendant traversal is independent of folder insertion order and handles cycles',()=>{
  const folders=Array.from({length:8},(_,i)=>({id:'f'+i,collectionId:'c',parentFolderId:i?'f'+(i-1):null,name:'Folder '+i})).reverse()
  const document={...workspace,folders}
  assert.equal(model.descendants(document,'f0').size,8)
  assert.equal(model.folderPath(document,'f7'),Array.from({length:8},(_,i)=>'Folder '+i).join(' / '))
  folders.at(-1).parentFolderId='f7'
  assert.equal(model.descendants(document,'f0').size,8)
  assert.equal(model.folderPath(document,'f7').split(' / ').length,8)
})
