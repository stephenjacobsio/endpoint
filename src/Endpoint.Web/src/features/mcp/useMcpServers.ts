import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadServers, McpError, saveServers } from './mcp-api'
import type { McpServer } from './mcp-api'
export function useMcpServers(demoMode:boolean,visible:boolean){
  const workspaceId = useActiveWorkspaceId()
  const [servers,setServers]=useState<McpServer[]>([])
  const [saved,setSaved]=useState<McpServer[]|null>(null)
  const [revision,setRevision]=useState(0)
  const [loading,setLoading]=useState(!demoMode)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [conflict,setConflict]=useState(false)
  const loaded=useRef(demoMode)
  const saveLock=useRef(false)
  const latest=useRef(servers);latest.current=servers
  const reload=useCallback(async(signal?:AbortSignal)=>{
    if(demoMode||saveLock.current)return
    setLoading(true);setError('')
    try{const data=await loadServers(signal,workspaceId);if(signal?.aborted)return;setServers(data.servers);setSaved(data.servers);setRevision(data.revision);setConflict(false);loaded.current=true}
    catch(cause){if(!signal?.aborted)setError(cause instanceof Error?cause.message:'Unable to load MCP servers.')}
    finally{if(!signal?.aborted)setLoading(false)}
  },[demoMode,workspaceId])
  useEffect(()=>{
    if(!visible||loaded.current)return
    const controller=new AbortController();void reload(controller.signal);return()=>controller.abort()
  },[visible,reload])
  const dirty=!!saved&&JSON.stringify(servers)!==JSON.stringify(saved)
  useEffect(()=>{
    if(!dirty||demoMode)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)
  },[dirty,demoMode])
  async function save(){
    if(demoMode||!dirty||conflict||loading||saveLock.current)return
    saveLock.current=true;setSaving(true);setError('')
    const snapshot=latest.current
    try{
      const data=await saveServers({revision,servers:snapshot},workspaceId)
      setSaved(data.servers);setRevision(data.revision)
      setServers(previous=>JSON.stringify(previous)===JSON.stringify(snapshot)?data.servers:previous)
      setConflict(false)
    }catch(cause){setConflict(cause instanceof McpError&&cause.status===409);setError(cause instanceof Error?cause.message:'Unable to save MCP servers.')}
    finally{saveLock.current=false;setSaving(false)}
  }
  return {servers,setServers,dirty,loading,saving,loaded:demoMode||saved!==null,error,conflict,reload,save}
}
