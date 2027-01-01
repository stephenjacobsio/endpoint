import { useMemo,useState } from 'react'
import { workspaceIndex } from './workspace-model'
import { ChevronDown, ChevronRight, Folder as FolderIcon, Layers3, MoreHorizontal, Plus, Search } from 'lucide-react'
import type { Collection, Folder, ItemRef, Target, WorkspaceDocument, WorkspaceRequest } from './workspace-model'

interface Props {
  document:WorkspaceDocument; activeId:string
  onOpen:(id:string)=>void; onNewCollection:()=>void; onNewFolder:(target:Target)=>void; onNewRequest:(target:Target)=>void
  onRename:(item:ItemRef)=>void; onDelete:(item:ItemRef)=>void; onMove:(id:string)=>void; onDuplicate:(id:string)=>void; onRunCollection:(id:string)=>void
}
export function WorkspaceTree({document,activeId,onOpen,onNewCollection,onNewFolder,onNewRequest,onRename,onDelete,onMove,onDuplicate,onRunCollection}:Props){
  const [search,setSearch]=useState('')
  const [closed,setClosed]=useState<Set<string>>(new Set())
  const [menu,setMenu]=useState<string|null>(null)
  const currentSearch=search.trim().toLowerCase()
  const index=useMemo(()=>workspaceIndex(document.folders,document.requests),[document.folders,document.requests])
  const match=(request:WorkspaceRequest)=>[request.name,request.method,request.language==='graphql'?'GraphQL':'REST',request.url].join(' ').toLowerCase().includes(currentSearch)
  const toggle=(id:string)=>setClosed(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next})
  function actions(item:ItemRef,name:string,target?:Target){
    const key=item.kind+':'+item.id
    return <div className="tree-action-wrap"><button className="tree-action icon-button" aria-label={'Actions for '+name} aria-expanded={menu===key} onClick={()=>setMenu(menu===key?null:key)}><MoreHorizontal size={15}/></button>
      {menu===key&&<><button className="tree-menu-backdrop" aria-label="Close menu" onClick={()=>setMenu(null)}/><div className="tree-menu" role="menu">
        {item.kind==='collection'&&<button role="menuitem" onClick={()=>{setMenu(null);onRunCollection(item.id)}}>Run collection</button>}
        {target&&<><button role="menuitem" onClick={()=>{setMenu(null);onNewRequest(target)}}>New request</button><button role="menuitem" onClick={()=>{setMenu(null);onNewFolder(target)}}>New folder</button></>}
        <button role="menuitem" onClick={()=>{setMenu(null);onRename(item)}}>Rename</button>
        {item.kind==='request'&&<><button role="menuitem" onClick={()=>{setMenu(null);onDuplicate(item.id)}}>Duplicate</button><button role="menuitem" onClick={()=>{setMenu(null);onMove(item.id)}}>Move to…</button></>}
        <button role="menuitem" className="danger-text" onClick={()=>{setMenu(null);onDelete(item)}}>Delete</button>
      </div></>}
    </div>
  }
  function renderRequest(request:WorkspaceRequest,level:number){
    if(currentSearch&&!match(request))return null
    return <div key={request.id} className={'tree-row tree-request '+(activeId===request.id?'active':'')} style={{paddingLeft:10+level*12}}>
      <button className="tree-label" onClick={()=>onOpen(request.id)}><span className={'method method-'+(request.language==='graphql'?'GQL':request.method)}>{request.language==='graphql'?'GQL':request.method==='DELETE'?'DEL':request.method}</span><span>{request.name}</span></button>
      {actions({kind:'request',id:request.id},request.name)}
    </div>
  }
  function renderFolder(folder:Folder,level:number,ancestry:Set<string>){
    if(ancestry.has(folder.id))return null
    const next=new Set([...ancestry,folder.id])
    const key='folder:'+folder.id
    const expanded=currentSearch||!closed.has(key)
    return <div key={folder.id}>
      <div className="tree-row" style={{paddingLeft:10+level*12}}>
        <button className="tree-label" onClick={()=>toggle(key)} aria-expanded={!!expanded}>{expanded?<ChevronDown size={13}/>:<ChevronRight size={13}/>}<FolderIcon className="folder-icon" size={15}/><span>{folder.name}</span></button>
        {actions({kind:'folder',id:folder.id},folder.name,{collectionId:folder.collectionId,folderId:folder.id})}
      </div>
      {expanded&&<>{index.childFolders(folder.collectionId,folder.id).map(f=>renderFolder(f,level+1,next))}{index.childRequests(folder.collectionId,folder.id).map(r=>renderRequest(r,level+1))}</>}
    </div>
  }
  function renderCollection(collection:Collection){
    const key='collection:'+collection.id
    const expanded=currentSearch||!closed.has(key)
    return <div className="tree-collection" key={collection.id}>
      <div className="tree-row tree-root"><button className="tree-label" onClick={()=>toggle(key)} aria-expanded={!!expanded}>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}<Layers3 size={16}/><span>{collection.name}</span></button>{actions({kind:'collection',id:collection.id},collection.name,{collectionId:collection.id,folderId:null})}</div>
      {expanded&&<>{index.childFolders(collection.id).map(f=>renderFolder(f,1,new Set()))}{index.childRequests(collection.id).map(r=>renderRequest(r,1))}</>}
    </div>
  }
  return <>
    <label className="search"><Search size={15}/><input placeholder="Search requests…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <div className="workspace-tree">{document.collections.map(renderCollection)}
      {!document.collections.length&&<div className="empty-sidebar"><Layers3 size={28}/><b>No collections yet</b><p>Create a collection to organize your requests.</p></div>}
    </div>
    <button className="new-request" disabled={document.collections.length>=20} onClick={onNewCollection}><Plus size={15}/> New collection</button>
  </>
}
