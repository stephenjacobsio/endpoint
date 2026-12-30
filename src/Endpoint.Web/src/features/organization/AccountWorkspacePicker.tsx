import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Layers3, Plus, Pencil, Trash2, X } from 'lucide-react'
import { WorkspaceIdContext, listAccountWorkspaces, createAccountWorkspace, renameAccountWorkspace, deleteAccountWorkspace } from './account-workspaces'
import type { AccountWorkspace } from './account-workspaces'
import './account-workspaces.css'

export interface WorkspaceSelection {
  active: AccountWorkspace
  workspaces: AccountWorkspace[]
  select: (id:string) => void
  create: (name:string) => Promise<void>
  rename: (name:string) => Promise<void>
  remove: () => Promise<void>
}

export function AccountWorkspaceHost({accountName, children}:{accountName:string;children:(selection:WorkspaceSelection)=>ReactNode}) {
  const storageKey = 'endpoint-workspace:' + accountName
  const [workspaces,setWorkspaces] = useState<AccountWorkspace[]>([])
  const [activeId,setActiveId] = useState('')
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  function select(id:string) {
    sessionStorage.setItem(storageKey,id)
    setActiveId(id)
  }
  async function load() {
    setLoading(true);setError('')
    try {
      const list = await listAccountWorkspaces()
      const remembered = sessionStorage.getItem(storageKey)
      const selected = list.find(w=>w.id===remembered) ?? list[0]
      if (!selected) throw new Error('No workspaces were returned for this account.')
      setWorkspaces(list);select(selected.id)
    } catch(cause) {setError(cause instanceof Error?cause.message:'Unable to load workspaces.')}
    finally {setLoading(false)}
  }
  useEffect(()=>{void load()},[])
  const active = workspaces.find(w=>w.id===activeId)
  if (!active) return <div className="workspace-loading" role="status">
    <Layers3 size={24}/><p>{loading?'Loading workspaces…':error||'No workspaces available.'}</p>
    {!loading&&<button className="small-button" onClick={()=>void load()}>Retry</button>}
  </div>
  const selection: WorkspaceSelection = {
    active,workspaces,select,
    async create(name) {
      const created = await createAccountWorkspace(name)
      setWorkspaces(previous=>[...previous,created]);select(created.id)
    },
    async rename(name) {
      const renamed = await renameAccountWorkspace(active.id,name)
      setWorkspaces(previous=>previous.map(w=>w.id===renamed.id?renamed:w))
    },
    async remove() {
      await deleteAccountWorkspace(active.id)
      const remaining = workspaces.filter(w=>w.id!==active.id)
      // Refresh the authoritative list in case another browser tab modified it.
      const list=await listAccountWorkspaces().catch(()=>remaining)
      setWorkspaces(list)
      if(list[0])select(list[0].id)
      else await load()
    }
  }
  return <WorkspaceIdContext.Provider value={active.id}>{children(selection)}</WorkspaceIdContext.Provider>
}

type Action = 'create' | 'rename' | 'delete'
export function AccountWorkspacePicker({selection, canLeave}:{selection:WorkspaceSelection;canLeave:()=>boolean}) {
  const [action,setAction] = useState<Action>()
  const [name,setName] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(()=>{
    if(!action)return
    const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)setAction(undefined)}
    window.addEventListener('keydown',dismiss)
    return()=>window.removeEventListener('keydown',dismiss)
  },[action,busy])
  function open(next:Action) {
    setError('');setName(next==='rename'?selection.active.name:'');setAction(next)
  }
  async function perform() {
    if (!action||busy) return
    if (action!=='rename'&&!canLeave()) return
    setBusy(true);setError('')
    try {
      if(action==='create')await selection.create(name.trim())
      else if(action==='rename')await selection.rename(name.trim())
      else await selection.remove()
      setAction(undefined)
    }catch(cause){setError(cause instanceof Error?cause.message:'Workspace change failed.')}
    finally{setBusy(false)}
  }
  return <div className="account-workspace-picker">
    <Layers3 size={16} aria-hidden="true"/>
    <select aria-label="Active workspace" title="Switch workspace" value={selection.active.id} disabled={busy}
      onChange={event=>{if(canLeave())selection.select(event.target.value)}}>
      {selection.workspaces.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
    </select>
    <button className="icon-button" title="Create workspace" aria-label="Create workspace" onClick={()=>open('create')}><Plus size={16}/></button>
    <button className="icon-button" title="Rename workspace" aria-label="Rename workspace" onClick={()=>open('rename')}><Pencil size={14}/></button>
    <button className="icon-button" title={selection.workspaces.length===1?'Keep at least one workspace':'Delete workspace'} aria-label="Delete workspace" disabled={selection.workspaces.length===1} onClick={()=>open('delete')}><Trash2 size={14}/></button>
    {action&&<div className="modal-overlay" onClick={()=>{if(!busy)setAction(undefined)}}>
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label={action+' workspace'} onClick={event=>event.stopPropagation()}>
        <div className="modal-header"><h2>{action==='create'?'Create workspace':action==='rename'?'Rename workspace':'Delete workspace'}</h2>
          <button className="icon-button" aria-label="Close" disabled={busy} onClick={()=>setAction(undefined)}><X size={19}/></button></div>
        {action==='delete'?<p>Permanently delete <strong>{selection.active.name}</strong> and all its requests, collections, environments, MCP servers and history? This cannot be undone.</p>
          :<label className="workspace-name-field">Workspace name<input autoFocus value={name} maxLength={100} placeholder="e.g. Personal APIs" disabled={busy} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&name.trim())void perform()}}/></label>}
        {error&&<p role="alert" className="workspace-picker-error">{error}</p>}
        <div className="workspace-picker-actions"><button className="small-button" disabled={busy} onClick={()=>setAction(undefined)}>Cancel</button>
          <button className="primary" disabled={busy||(action!=='delete'&&!name.trim())} onClick={()=>void perform()}>{busy?'Working…':action==='create'?'Create':action==='rename'?'Rename':'Delete permanently'}</button></div>
      </section>
    </div>}
  </div>
}
