import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceDocument } from './workspace-model'
import { emptyWorkspace } from './workspace-model'
import { loadWorkspace, saveWorkspace, WorkspaceError } from './workspace-api'
import { examples } from '../rest/sample'

function demoDocument():WorkspaceDocument{
  return {collections:[{id:'coffee',name:'Coffee API'}],folders:[],
    requests:examples.map(r=>({...r,collectionId:'coffee',query:r.id==='shops'?[{key:'limit',value:'10',enabled:true},{key:'page',value:'1',enabled:true}]:[],headers:[{key:'Accept',value:'application/json',enabled:true}],timeoutSeconds:15,language:'json'})),
    environments:[{id:'local',name:'Local',baseUrl:'http://localhost:5000',variables:[]},{id:'staging',name:'Staging',baseUrl:'https://staging.example.test',variables:[]},{id:'production',name:'Production',baseUrl:'https://api.example.test',variables:[]}],selectedEnvironmentId:'local'}
}
export function useWorkspace(demoMode:boolean){
  const [document,setDocument]=useState<WorkspaceDocument>(()=>demoMode?demoDocument():emptyWorkspace())
  const [saved,setSaved]=useState<WorkspaceDocument|null>(null)
  const [revision,setRevision]=useState(0)
  const [loading,setLoading]=useState(!demoMode)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [conflict,setConflict]=useState(false)
  const current=useRef(document);current.current=document
  const saveLock=useRef(false)
  const reload=useCallback(async(signal?:AbortSignal)=>{
    if(demoMode||saveLock.current)return
    setLoading(true);setError('')
    try{
      const result=await loadWorkspace(signal)
      if(signal?.aborted)return
      setDocument(result.workspace);setSaved(result.workspace);setRevision(result.revision);setConflict(false)
    }catch(cause){if(!signal?.aborted)setError(cause instanceof Error?cause.message:'Unable to load workspace.')}
    finally{if(!signal?.aborted)setLoading(false)}
  },[demoMode])
  useEffect(()=>{const controller=new AbortController();void reload(controller.signal);return()=>controller.abort()},[reload])
  const dirty=!!saved&&JSON.stringify(document)!==JSON.stringify(saved)
  useEffect(()=>{
    if(!dirty||demoMode)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return()=>window.removeEventListener('beforeunload',warn)
  },[dirty,demoMode])
  async function save(){
    if(demoMode||!saved||saveLock.current||conflict||loading||!dirty)return
    saveLock.current=true;setSaving(true);setError('')
    const submitted=current.current
    try{
      if(new TextEncoder().encode(JSON.stringify(submitted)).length>512*1024)throw new Error('Workspace exceeds the 512 KiB storage limit.')
      const result=await saveWorkspace({revision,workspace:submitted})
      setRevision(result.revision);setSaved(result.workspace)
      // Keep edits made while the network request was in flight; never overwrite them.
      setDocument(previous=>JSON.stringify(previous)===JSON.stringify(submitted)?result.workspace:previous)
      setConflict(false)
    }catch(cause){setConflict(cause instanceof WorkspaceError&&cause.status===409);setError(cause instanceof Error?cause.message:'Unable to save workspace.')}
    finally{saveLock.current=false;setSaving(false)}
  }
  return {document,setDocument,revision,loading,saving,dirty,loaded:demoMode||saved!==null,conflict,error,reload,save}
}
