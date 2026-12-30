import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useState } from 'react'
import { Download, Upload, X } from 'lucide-react'
import type { WorkspaceDocument } from './workspace-model'
import { mergeImportedWorkspace, selectWorkspaceSubset } from './workspace-model'
import type { ExchangeFormat, ImportPreview } from './workspace-api'
import { exportWorkspace, importWorkspace } from './workspace-api'

export function ExchangeDialog({document,demoMode,onClose,onImport}:{
  document:WorkspaceDocument;demoMode:boolean;onClose:()=>void;onImport:(value:WorkspaceDocument)=>void
}){
  const workspaceId = useActiveWorkspaceId()
  const [mode,setMode]=useState<'import'|'export'>('import')
  const [format,setFormat]=useState<ExchangeFormat>('postman')
  const [source,setSource]=useState('')
  const [preview,setPreview]=useState<ImportPreview>()
  const [requests,setRequests]=useState<Set<string>>(new Set())
  const [collections,setCollections]=useState<Set<string>>(new Set())
  const [environments,setEnvironments]=useState<Set<string>>(new Set())
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [warnings,setWarnings]=useState<string[]>([])
  const [downloaded,setDownloaded]=useState(false)
  function reset(){setPreview(undefined);setRequests(new Set());setCollections(new Set());setEnvironments(new Set());setWarnings([]);setError('');setDownloaded(false)}
  async function parse(){
    if(demoMode||busy||!source.trim())return
    setBusy(true);reset()
    try{const result=await importWorkspace(format,source,workspaceId);setPreview(result);setWarnings(result.warnings)}
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to parse import.')}
    finally{setBusy(false)}
  }
  async function download(){
    if(demoMode||busy||(!requests.size&&!collections.size))return
    setBusy(true);setError('');setDownloaded(false)
    try{
      const selected=selectWorkspaceSubset(document,requests,collections,environments)
      const result=await exportWorkspace(format,selected,workspaceId);setWarnings(result.warnings)
      const blob=new Blob([result.document],{type:'application/json;charset=utf-8'})
      const url=URL.createObjectURL(blob)
      const a=window.document.createElement('a');a.href=url;a.download=format==='postman'?'endpoint.postman_collection.json':'endpoint.openapi.json'
      a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setDownloaded(true)
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to export.')}
    finally{setBusy(false)}
  }
  function toggle(set:React.Dispatch<React.SetStateAction<Set<string>>>,id:string,checked:boolean){
    set(old=>{const next=new Set(old);if(checked)next.add(id);else next.delete(id);return next})
  }
  function chooseCollection(id:string,checked:boolean){
    toggle(setCollections,id,checked)
    setRequests(old=>{const next=new Set(old);for(const r of (mode==='export'?document:preview?.workspace)?.requests.filter(r=>r.collectionId===id)??[]){if(checked)next.add(r.id);else next.delete(r.id)}return next})
  }
  function selectionList(source:WorkspaceDocument){
    return <>
      <div className="import-selection-head"><b>Select items to {mode==='import'?'add':'export'}</b><span>{requests.size} requests · {environments.size} environments</span></div>
      <button className="small-button" disabled={busy} onClick={()=>{setCollections(new Set(source.collections.map(c=>c.id)));setRequests(new Set(source.requests.map(r=>r.id)));setEnvironments(new Set(source.environments.map(e=>e.id)))}}>Select all</button> <button className="small-button" disabled={busy} onClick={()=>{setCollections(new Set());setRequests(new Set());setEnvironments(new Set())}}>Clear selection</button>
      {source.collections.map(c=><div className="import-collection" key={c.id}><label><input type="checkbox" disabled={busy} checked={collections.has(c.id)&&source.requests.filter(r=>r.collectionId===c.id).every(r=>requests.has(r.id))} onChange={e=>chooseCollection(c.id,e.target.checked)}/><b>{c.name}</b></label>{source.requests.filter(r=>r.collectionId===c.id).map(r=><label className="import-request" key={r.id}><input type="checkbox" disabled={busy} checked={requests.has(r.id)} onChange={e=>toggle(setRequests,r.id,e.target.checked)}/><span className={'method method-'+r.method}>{r.method}</span><span>{r.name}</span></label>)}</div>)}
      {source.environments.map(e=><label key={e.id}><input type="checkbox" disabled={busy} checked={environments.has(e.id)} onChange={event=>toggle(setEnvironments,e.id,event.target.checked)}/>Environment: {e.name}</label>)}
    </>
  }
  function add(){
    if(!preview)return
    const merged=mergeImportedWorkspace(document,preview.workspace,requests,collections,environments)
    if(merged.collections.length>20||merged.folders.length>100||merged.requests.length>200||merged.environments.length>30){setError('Selection would exceed workspace limits. Select fewer items.');return}
    onImport(merged);onClose()
  }
  return <div className="modal-overlay" onClick={()=>{if(!busy)onClose()}}>
    <section className="settings-modal exchange-modal" role="dialog" aria-modal="true" aria-label="Import or export workspace" onClick={e=>e.stopPropagation()}>
      <div className="modal-header"><h2>Import / export</h2><button className="icon-button" aria-label="Close exchange" disabled={busy} onClick={onClose}><X size={20}/></button></div>
      <nav className="exchange-tabs"><button className={mode==='import'?'active':''} disabled={busy} onClick={()=>{setMode('import');reset()}}><Upload size={15}/> Import</button><button className={mode==='export'?'active':''} disabled={busy} onClick={()=>{setMode('export');reset()}}><Download size={15}/> Export</button></nav>
      <label className="exchange-format">Format<select value={format} disabled={busy} onChange={e=>{setFormat(e.target.value as ExchangeFormat);reset()}}><option value="postman">Postman collection (JSON)</option><option value="openapi">OpenAPI (JSON)</option></select></label>
      {demoMode&&<div className="example-notice">Import and export require an authenticated backend. Demo mode is not persisted.</div>}
      {mode==='import'?<>
        <p className="help-text">Import previews candidates only. Nothing executes or saves automatically; select what you want to add.</p>
        <label className="exchange-file">Choose JSON file<input type="file" accept=".json,application/json" disabled={busy||demoMode} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;reset();if(file.size>512*1024){setError('Import file exceeds 512 KiB.');return}try{setSource(await file.text())}catch{setError('Unable to read selected file.')}}}/></label>
        <textarea className="exchange-source" aria-label="Import JSON" value={source} placeholder="Or paste a JSON document..." maxLength={512*1024} disabled={busy||demoMode} onChange={e=>{setSource(e.target.value);reset()}}/>
        {!preview&&<button className="primary" onClick={()=>void parse()} disabled={busy||demoMode||!source.trim()}>{busy?'Parsing…':'Preview import'}</button>}
        {preview&&<div className="import-selection">{selectionList(preview.workspace)}
          <div className="organization-actions"><button className="small-button" onClick={reset}>Back</button><button className="primary" disabled={!requests.size&&!collections.size&&!environments.size} onClick={add}>Add selected (unsaved)</button></div>
        </div>}
      </>:<><p className="help-text">Select exactly which collections, requests and environments to export. Selected items include unsaved edits and necessary ancestor folders. Sensitive headers, values and request credentials are sanitized by the backend. Arbitrary values may still contain sensitive information. Review the downloaded file before sharing.</p><div className="import-selection">{selectionList(document)}</div>{!requests.size&&!collections.size&&<p className="help-text">Select at least one collection or request to export. Environments are optional.</p>}<button className="primary" disabled={busy||demoMode||(!requests.size&&!collections.size)} onClick={()=>void download()}><Download size={16}/>{busy?'Preparing…':'Download selected sanitized JSON'}</button>{downloaded&&<p className="help-text">Download prepared. Your workspace was not modified.</p>}</>}
      {error&&<div className="rest-error" role="alert">{error}</div>}
      {!!warnings.length&&<div className="exchange-warnings"><b>Notes</b><ul>{warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></div>}
    </section>
  </div>
}
