import type { Method } from '../../types/workspace'
import type { KeyValue } from '../rest/rest-api'
import type { RequestAuth } from '../rest/request-auth'
import type { RequestAssertion } from '../rest/assertions'
import type { EnvironmentVariable } from '../rest/templates'
import type { EditorLanguage } from '../rest/MonacoTextEditor'

export interface Collection { id:string; name:string }
export interface Folder { id:string; collectionId:string; name:string; parentFolderId?:string|null }
export interface WorkspaceRequest {
  id:string; collectionId:string; folderId?:string|null; name:string; method:Method; url:string; body?:string|null
  query:KeyValue[]; headers:KeyValue[]; timeoutSeconds:number; language:EditorLanguage; auth?:RequestAuth; description?:string; assertions?:RequestAssertion[]
}
export interface WorkspaceEnvironment { id:string; name:string; baseUrl?:string|null; variables:EnvironmentVariable[] }
export interface WorkspaceDocument {
  collections:Collection[]; folders:Folder[]; requests:WorkspaceRequest[]; environments:WorkspaceEnvironment[]
  selectedEnvironmentId?:string|null
}
export interface WorkspaceVersion {revision:number;workspace:WorkspaceDocument}
export interface Target {collectionId:string;folderId?:string|null}
export type ItemRef={kind:'collection'|'folder'|'request';id:string}
export const emptyWorkspace=():WorkspaceDocument=>({collections:[],folders:[],requests:[],environments:[],selectedEnvironmentId:null})

/** Build adjacency lists once, then traverse each folder/request at most once.
 *  IDs are unique across each entity type; group by collection and parent to
 *  preserve collection boundaries even while rendering uncommitted edits. */
export function workspaceIndex(folders:Folder[],requests:WorkspaceRequest[]) {
  const parentKey=(collectionId:string,folderId?:string|null)=>collectionId+':'+(folderId??'')
  const folderChildren=new Map<string,Folder[]>()
  const requestChildren=new Map<string,WorkspaceRequest[]>()
  const foldersById=new Map<string,Folder>()
  for(const folder of folders){
    foldersById.set(folder.id,folder)
    const key=parentKey(folder.collectionId,folder.parentFolderId)
    const siblings=folderChildren.get(key)
    if(siblings)siblings.push(folder);else folderChildren.set(key,[folder])
  }
  for(const request of requests){
    const key=parentKey(request.collectionId,request.folderId)
    const siblings=requestChildren.get(key)
    if(siblings)siblings.push(request);else requestChildren.set(key,[request])
  }
  return {
    foldersById,
    childFolders:(collectionId:string,folderId?:string|null):readonly Folder[]=>folderChildren.get(parentKey(collectionId,folderId))??[],
    childRequests:(collectionId:string,folderId?:string|null):readonly WorkspaceRequest[]=>requestChildren.get(parentKey(collectionId,folderId))??[],
  }
}
export function descendants(document:WorkspaceDocument,folderId:string):Set<string>{
  const index=workspaceIndex(document.folders,[])
  const result=new Set<string>([folderId])
  const root=index.foldersById.get(folderId)
  if(!root)return result
  const pending=[folderId]
  while(pending.length){
    const parent=pending.pop()!
    for(const folder of index.childFolders(root.collectionId,parent)){
      if(result.has(folder.id))continue
      result.add(folder.id)
      pending.push(folder.id)
    }
  }
  return result
}
export function affectedItems(document:WorkspaceDocument,item:ItemRef) {
  const folderIds=item.kind==='collection'?new Set(document.folders.filter(f=>f.collectionId===item.id).map(f=>f.id)):item.kind==='folder'?descendants(document,item.id):new Set<string>()
  const requests=document.requests.filter(r=>item.kind==='request'?r.id===item.id:item.kind==='collection'?r.collectionId===item.id:!!r.folderId&&folderIds.has(r.folderId))
  return {folderIds,requestIds:new Set(requests.map(r=>r.id))}
}
export function deleteItem(document:WorkspaceDocument,item:ItemRef):WorkspaceDocument {
  const {folderIds,requestIds}=affectedItems(document,item)
  return {...document,collections:document.collections.filter(c=>item.kind!=='collection'||c.id!==item.id),
    folders:document.folders.filter(f=>!folderIds.has(f.id)),requests:document.requests.filter(r=>!requestIds.has(r.id))}
}
export function moveRequest(document:WorkspaceDocument,id:string,target:Target):WorkspaceDocument {
  if(!document.collections.some(c=>c.id===target.collectionId)||target.folderId&&!document.folders.some(f=>f.id===target.folderId&&f.collectionId===target.collectionId))
    throw new Error('Request destination does not exist.')
  return {...document,requests:document.requests.map(r=>r.id===id?{...r,...target}:r)}
}
export function renameItem(document:WorkspaceDocument,item:ItemRef,name:string):WorkspaceDocument{
  const clean=name.trim()
  if(!clean||clean.length>100)throw new Error('Use a name between 1 and 100 characters.')
  const key=item.kind==='collection'?'collections':item.kind==='folder'?'folders':'requests'
  if(item.kind==='collection'&&document.collections.some(c=>c.id!==item.id&&c.name.trim().toLowerCase()===clean.toLowerCase()))throw new Error('Collection names must be unique.')
  return {...document,[key]:document[key].map(value=>value.id===item.id?{...value,name:clean}:value)}
}
export function folderPath(document:WorkspaceDocument,folderId:string):string{
  const names:string[]=[]
  const seen=new Set<string>()
  const lookup=new Map(document.folders.map(f=>[f.id,f]))
  let current=lookup.get(folderId)
  while(current&&!seen.has(current.id)){seen.add(current.id);names.push(current.name);current=current.parentFolderId?lookup.get(current.parentFolderId):undefined}
  return names.reverse().join(' / ')
}
export function uniqueImportedName(name:string,used:Set<string>):string{
  const original=name.trim()||'Imported item'
  let candidate=original.slice(0,100)
  let i=2
  while(used.has(candidate.toLowerCase())){
    const suffix=' ('+i+++')'
    candidate=original.slice(0,100-suffix.length)+suffix
  }
  used.add(candidate.toLowerCase())
  return candidate
}
/** Copy only explicitly selected entities, plus request ancestor folders; never mutate the source. */
export function selectWorkspaceSubset(
  document:WorkspaceDocument, requestIds:Set<string>, collectionIds:Set<string>, environmentIds:Set<string>,
):WorkspaceDocument {
  const requests=document.requests.filter(r=>requestIds.has(r.id))
  const includedCollectionIds=new Set([...collectionIds,...requests.map(r=>r.collectionId)])
  const collections=document.collections.filter(c=>includedCollectionIds.has(c.id))
  const folderIds=new Set<string>()
  const folderLookup=new Map(document.folders.map(f=>[f.id,f]))
  for(const request of requests){
    let folder=request.folderId?folderLookup.get(request.folderId):undefined
    while(folder&&!folderIds.has(folder.id)){
      folderIds.add(folder.id)
      folder=folder.parentFolderId?folderLookup.get(folder.parentFolderId):undefined
    }
  }
  for(const folder of document.folders)if(collectionIds.has(folder.collectionId))folderIds.add(folder.id)
  const environments=document.environments.filter(e=>environmentIds.has(e.id))
  return {
    collections,
    folders:document.folders.filter(f=>folderIds.has(f.id)&&includedCollectionIds.has(f.collectionId)),
    requests,
    environments,
    selectedEnvironmentId:environments.some(e=>e.id===document.selectedEnvironmentId)?document.selectedEnvironmentId:null,
  }
}
export function mergeImportedWorkspace(
  current:WorkspaceDocument, candidate:WorkspaceDocument,
  requestIds:Set<string>, collectionIds:Set<string>, environmentIds:Set<string>, newId:()=>string=()=>crypto.randomUUID(),
):WorkspaceDocument{
  const selectedRequests=candidate.requests.filter(r=>requestIds.has(r.id))
  const selectedCollections=new Set([...collectionIds,...selectedRequests.map(r=>r.collectionId)])
  const neededFolders=new Set<string>()
  const folderLookup=new Map(candidate.folders.map(f=>[f.id,f]))
  for(const request of selectedRequests){
    let folder=request.folderId?folderLookup.get(request.folderId):undefined
    while(folder&&!neededFolders.has(folder.id)){neededFolders.add(folder.id);folder=candidate.folders.find(f=>f.id===folder?.parentFolderId)}
  }
  // Explicitly selected collections also preserve their empty folder structure.
  for(const folder of candidate.folders)if(collectionIds.has(folder.collectionId))neededFolders.add(folder.id)
  const collections=candidate.collections.filter(c=>selectedCollections.has(c.id))
  const collectionMap=new Map(collections.map(c=>[c.id,newId()]))
  const folders=candidate.folders.filter(f=>neededFolders.has(f.id)&&collectionMap.has(f.collectionId))
  const folderMap=new Map(folders.map(f=>[f.id,newId()]))
  const usedCollectionNames=new Set(current.collections.map(c=>c.name.trim().toLowerCase()))
  const usedEnvironmentNames=new Set(current.environments.map(e=>e.name.trim().toLowerCase()))
  const importedEnvironments=candidate.environments.filter(e=>environmentIds.has(e.id)).map(e=>({...e,name:uniqueImportedName(e.name,usedEnvironmentNames),id:newId()}))
  return {...current,
    collections:[...current.collections,...collections.map(c=>({...c,name:uniqueImportedName(c.name,usedCollectionNames),id:collectionMap.get(c.id)!}))],
    folders:[...current.folders,...folders.map(f=>({...f,id:folderMap.get(f.id)!,collectionId:collectionMap.get(f.collectionId)!,parentFolderId:f.parentFolderId?folderMap.get(f.parentFolderId)??null:null}))],
    requests:[...current.requests,...selectedRequests.filter(r=>collectionMap.has(r.collectionId)).map(r=>({...r,id:newId(),collectionId:collectionMap.get(r.collectionId)!,folderId:r.folderId?folderMap.get(r.folderId)??null:null}))],
    environments:[...current.environments,...importedEnvironments],
    selectedEnvironmentId:current.selectedEnvironmentId??importedEnvironments[0]?.id??null,
  }
}
