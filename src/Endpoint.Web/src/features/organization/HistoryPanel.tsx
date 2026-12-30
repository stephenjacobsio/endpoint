import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useCallback, useEffect, useState } from 'react'
import { Clock3, RefreshCw, Trash2 } from 'lucide-react'
import { clearHistory, loadHistory } from './workspace-api'
import type { HistoryEntry } from './workspace-api'
export function HistoryPanel({demoMode,refreshKey}:{demoMode:boolean;refreshKey:number}){
  const workspaceId = useActiveWorkspaceId()
  const [entries,setEntries]=useState<HistoryEntry[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [confirm,setConfirm]=useState(false)
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    if(demoMode)return
    setBusy(true);setError('')
    try{const next=await loadHistory(signal,workspaceId);if(!signal?.aborted)setEntries(next.entries)}
    catch(cause){if(!signal?.aborted)setError(cause instanceof Error?cause.message:'Unable to load history.')}
    finally{if(!signal?.aborted)setBusy(false)}
  },[demoMode,workspaceId])
  useEffect(()=>{const controller=new AbortController();void refresh(controller.signal);return()=>controller.abort()},[refresh,refreshKey])
  async function clear(){
    setBusy(true);setError('')
    try{await clearHistory(workspaceId);setConfirm(false);await refresh()}
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to clear history.');setBusy(false)}
  }
  return <div className="history-panel">
    <div className="history-tools"><button className="small-button" disabled={busy||demoMode} onClick={()=>void refresh()}><RefreshCw size={12}/> Refresh</button><button className="small-button" disabled={busy||demoMode||!entries.length} onClick={()=>setConfirm(true)}><Trash2 size={12}/> Clear</button></div>
    <p className="help-text">Real requests only. Stores origin, status and latency, never paths, query strings, headers or bodies.</p>
    {confirm&&<div className="history-confirm"><b>Clear all history?</b><p>This permanently removes your saved execution history.</p><div><button className="small-button" onClick={()=>setConfirm(false)}>Cancel</button><button className="danger-button" disabled={busy} onClick={()=>void clear()}>Clear history</button></div></div>}
    {error&&<p className="environment-diagnostic" role="alert">{error}</p>}
    {!entries.length&&<div className="empty-sidebar"><Clock3 size={29}/><b>{busy?'Loading history…':demoMode?'Demo history is empty':'No requests yet'}</b><p>{demoMode?'Sign in to see saved history.':'Send a request or run a sequence.'}</p></div>}
    {entries.map(entry=><div className="history-entry" key={entry.id}><div><span className={'method method-'+entry.method}>{entry.method}</span><b className={(entry.statusCode??0)>=200&&(entry.statusCode??0)<300?'runner-good':'runner-bad'}>{entry.statusCode||'Error'}</b><small>{Math.round(entry.elapsedMs)} ms</small></div><span title={entry.destination}>{entry.destination}</span><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>{entry.error&&<small title={entry.error}>{entry.error}</small>}</div>)}
  </div>
}
