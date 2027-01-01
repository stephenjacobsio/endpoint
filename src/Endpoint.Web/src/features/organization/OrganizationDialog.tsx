import { useEffect, useState } from 'react'
import { Folder, X } from 'lucide-react'
import type { ItemRef, Target, WorkspaceDocument } from './workspace-model'
import { affectedItems, folderPath } from './workspace-model'
import type { RequestProtocol } from '../graphql/request-protocol'
export type OrganizationAction =
  {type:'collection';requestProtocol?:RequestProtocol}|{type:'folder';target:Target}|{type:'rename';item:ItemRef}|
  {type:'delete';item:ItemRef}|{type:'move';id:string}|{type:'reload'}|{type:'signout'}|
  {type:'environment'}|{type:'rename-environment';id:string}|{type:'delete-environment';id:string}
export function OrganizationDialog({action,document,onCancel,onConfirm}:{
  action:OrganizationAction;document:WorkspaceDocument;onCancel:()=>void
  onConfirm:(value?:string|Target)=>void
}){
  const item='item' in action?action.item:undefined
  const entity=item?(item.kind==='collection'?document.collections:item.kind==='folder'?document.folders:document.requests).find(i=>i.id===item.id):undefined
  const environment='id' in action&&(action.type==='rename-environment'||action.type==='delete-environment')?document.environments.find(e=>e.id===action.id):undefined
  const request=action.type==='move'?document.requests.find(r=>r.id===action.id):undefined
  const [name,setName]=useState(entity?.name??environment?.name??'')
  const [collectionId,setCollection]=useState(request?.collectionId??document.collections[0]?.id??'')
  const [folderId,setFolder]=useState(request?.folderId??'')
  const destructive=action.type==='delete'||action.type==='reload'||action.type==='signout'||action.type==='delete-environment'
  const count=item&&action.type==='delete'?affectedItems(document,item):undefined
  useEffect(()=>{const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape')onCancel()};window.addEventListener('keydown',cancel);return()=>window.removeEventListener('keydown',cancel)},[onCancel])
  const title=action.type==='collection'?'New collection':action.type==='folder'?'New folder':action.type==='rename'?'Rename '+item?.kind:action.type==='move'?'Move request':action.type==='reload'?'Discard local changes?':action.type==='signout'?'Sign out with unsaved changes?':action.type==='environment'?'New environment':action.type==='rename-environment'?'Rename environment':action.type==='delete-environment'?'Delete environment?':'Delete '+item?.kind+'?'
  function submit(){
    if(destructive){onConfirm();return}
    if(action.type==='move'){onConfirm({collectionId,folderId:folderId||null});return}
    if(name.trim())onConfirm(name.trim())
  }
  return <div className="modal-overlay" onClick={onCancel}><section className="settings-modal organization-modal" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}>
    <div className="modal-header"><h2><Folder size={18}/>{title}</h2><button className="icon-button" aria-label="Close organization dialog" onClick={onCancel}><X size={18}/></button></div>
    <form onSubmit={e=>{e.preventDefault();submit()}}>
      {action.type==='delete'&&<p className="organization-warning">Delete <b>{entity?.name}</b>? {count&&item?.kind!=='request'&&<>This removes {count.folderIds.size} folder(s) and {count.requestIds.size} request(s) including descendants.</>} Changes remain local until Save.</p>}
      {action.type==='signout'&&<p className="organization-warning">Signing out will discard unsaved workspace edits. Cancel and save first to preserve changes.</p>}
      {action.type==='reload'&&<p className="organization-warning">The server version will replace all workspace edits that haven't been saved. Export a sanitized copy first if you need to preserve your changes.</p>}
      {action.type==='delete-environment'&&<p className="organization-warning">Delete <b>{environment?.name}</b> and its variables? Requests that reference these variables may need a new environment.</p>}
      {action.type==='move'&&<><p className="help-text">Choose the collection and optional folder for {request?.name}.</p><label>Collection<select value={collectionId} onChange={e=>{setCollection(e.target.value);setFolder('')}}>{document.collections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Folder<select value={folderId} onChange={e=>setFolder(e.target.value)}><option value="">Collection root</option>{document.folders.filter(f=>f.collectionId===collectionId).map(f=><option key={f.id} value={f.id}>{folderPath(document,f.id)}</option>)}</select></label></>}
      {!destructive&&action.type!=='move'&&<label>Name<input autoFocus aria-label="Organization name" required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Enter a name"/></label>}
      <div className="organization-actions"><button className="small-button" type="button" onClick={onCancel}>Cancel</button><button className={destructive?'danger-button':'primary'} type="submit" disabled={!destructive&&(action.type==='move'?!collectionId:!name.trim())}>{action.type==='reload'?'Discard and reload':action.type==='signout'?'Discard and sign out':destructive?'Delete':action.type==='move'?'Move':action.type.startsWith('rename')?'Rename':'Create'}</button></div>
    </form>
  </section></div>
}
