import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useEffect, useState } from 'react'
import { Activity, CircleHelp, Play, Square, X } from 'lucide-react'
import type { RestRequest, RestResponse, RunStatus } from './rest-api'
import { cancelRun, durationUpperBound, getRun, latencyStats, requiresRepeatConfirmation, runIsActive, startRun } from './rest-api'

export function RequestRunner({request, displayUrl, enabled, onClose, onResponse}: {
  request: RestRequest; displayUrl?:string; enabled: boolean; onClose: ()=>void; onResponse:(response: RestResponse)=>void
}) {
  const workspaceId = useActiveWorkspaceId()
  const [count,setCount]=useState(5)
  const [interval,setIntervalSeconds]=useState(2)
  const [confirmed,setConfirmed]=useState(false)
  const [run,setRun]=useState<RunStatus>()
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const active=!!run&&runIsActive(run)
  const maxDuration=durationUpperBound(count,interval,request.timeoutSeconds)
  const risky=count>1&&requiresRepeatConfirmation(request.method)
  const stats=latencyStats(run?.results??[])
  const valid=Number.isInteger(count)&&count>=1&&count<=50&&Number.isInteger(interval)&&interval>=1&&interval<=60&&(count-1)*interval<600&&(!risky||confirmed)
  const runningId=active?run?.id:undefined
  useEffect(()=>{
    if(!runningId)return
    let disposed=false
    let timer:number|undefined
    const poll=async()=>{
      try {
        const updated=await getRun(runningId,workspaceId)
        if(disposed)return
        setRun(updated)
        setError('')
        if(updated.lastResponse)onResponse(updated.lastResponse)
        if(runIsActive(updated))timer=window.setTimeout(()=>void poll(),1000)
      }catch(cause){
        if(disposed)return
        setError(cause instanceof Error?cause.message:'Unable to check run progress.')
        timer=window.setTimeout(()=>void poll(),2000)
      }
    }
    timer=window.setTimeout(()=>void poll(),1000)
    return()=>{disposed=true;window.clearTimeout(timer)}
  },[runningId,onResponse])
  async function startRequestRun(){
    if(!enabled||!valid||pending||active)return
    setPending(true);setError('')
    try { const next=await startRun(request,{count,intervalSeconds:interval,confirmNonIdempotent:confirmed},workspaceId);setRun(next);if(next.lastResponse)onResponse(next.lastResponse) }
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to start the run.')}
    finally{setPending(false)}
  }
  async function stopRequestRun(){
    if(!run||!active||pending)return
    setPending(true);setError('')
    try {const next=await cancelRun(run.id,workspaceId);setRun(next);if(next.lastResponse)onResponse(next.lastResponse)}
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to stop the run.')}
    finally{setPending(false)}
  }
  return <div className="modal-overlay" onClick={()=>{if(!active&&!pending)onClose()}}>
    <section className="runner-modal settings-modal" role="dialog" aria-modal="true" aria-label="Request runner" onClick={e=>e.stopPropagation()}>
      <div className="modal-header"><div><div className="runner-eyebrow"><Activity size={15}/> REQUEST RUNNER</div><h2>Run request repeatedly</h2></div><button className="icon-button" disabled={active||pending} aria-label="Close runner" onClick={onClose}><X size={19}/></button></div>
      <div className="runner-target"><b className={'method-'+request.method}>{request.method}</b><code title={displayUrl??request.url}>{displayUrl??request.url}</code></div>
      <div className="runner-inputs"><label>Iterations<input type="number" min={1} max={50} step={1} value={Number.isNaN(count)?'':count} onChange={e=>{setCount(e.target.valueAsNumber);setConfirmed(false)}} disabled={active||pending}/><small>1–50 requests</small></label><label>Interval (seconds)<input type="number" min={1} max={60} step={1} value={Number.isNaN(interval)?'':interval} onChange={e=>{setIntervalSeconds(e.target.valueAsNumber);setConfirmed(false)}} disabled={active||pending}/><small>1–60 seconds</small></label></div>
      <div className="runner-details"><CircleHelp size={15}/> Sequential execution · {request.timeoutSeconds}s timeout · {Number.isFinite(maxDuration)?Math.min(10,Math.ceil(maxDuration/60)):'—'} min maximum (server hard limit: 10 min)</div>
      {risky&&<label className="runner-confirm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={pending||active}/><span>I understand that repeating this {request.method} request can create, change or delete data multiple times.</span></label>}
      {!enabled&&<div className="example-notice"><CircleHelp size={15}/>UI demo only. Sign in to an available backend to start a real run.</div>}
      {error&&<div className="rest-error" role="alert">{error}</div>}
      {run&&<div className="runner-results" aria-live="polite"><div className="runner-progress-title"><b>{run.state}</b><span>{run.completed} / {run.total}</span></div><progress max={run.total} value={run.completed}/><div className="runner-stat-row"><span><b>{run.succeeded}</b> succeeded</span><span><b>{run.failed}</b> failed</span><span><b>{stats?Math.round(stats.average)+" ms":"—"}</b> avg</span><span><b>{stats?Math.round(stats.min)+" ms":"—"}</b> min</span><span><b>{stats?Math.round(stats.p95)+" ms":"—"}</b> p95</span><span><b>{stats?Math.round(stats.max)+" ms":"—"}</b> max</span></div><div className="runner-iterations">{run.results.map(r=><div key={r.iteration}><span>#{r.iteration}</span><b className={r.error||(r.statusCode??0)>=400?'runner-bad':'runner-good'}>{r.error?'Error':r.statusCode??'—'}</b><span>{Math.round(r.elapsedMs)} ms</span>{r.error&&<span title={r.error}>{r.error}</span>}</div>)}</div></div>}
      <div className="runner-actions">{active?<button className="runner-stop" type="button" disabled={pending||run.state==="cancelled"} onClick={()=>void stopRequestRun()}><Square size={15}/>{run.state==="cancelled"?"Stopping…":"Stop run"}</button>:<><button className="small-button" disabled={pending} onClick={onClose}>Close</button><button className="primary" disabled={!enabled||!valid||pending} onClick={()=>void startRequestRun()}><Play size={15}/>{pending?'Starting…':'Start run'}</button></>}</div>
    </section>
  </div>
}
