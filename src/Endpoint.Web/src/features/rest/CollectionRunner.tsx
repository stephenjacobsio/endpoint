import { useEffect,useRef,useState } from 'react'
import { ArrowDown, ArrowUp, Play,X } from 'lucide-react'
import type { CollectionRunItem,CollectionRunResult } from './collection-run'
import { orderedSelection,runDelay } from './collection-run'
import { executeRequest,requiresRepeatConfirmation } from './rest-api'
import { evaluateAssertions } from './assertions'

export function CollectionRunner({name,items:initialItems,workspaceId,onClose,onResult,enabled}:{name:string;items:CollectionRunItem[];workspaceId?:string;onClose:()=>void;onResult:(result:CollectionRunResult)=>void;enabled:boolean}){
  const [items,setItems]=useState(initialItems)
  const [selected,setSelected]=useState<Set<string>>(()=>new Set(initialItems.filter(i=>i.request).slice(0,10).map(i=>i.id)))
  const [confirmed,setConfirmed]=useState(false)
  const [running,setRunning]=useState(false)
  const [results,setResults]=useState<CollectionRunResult[]>([])
  const [status,setStatus]=useState('')
  const [started,setStarted]=useState(false)
  const controller=useRef<AbortController|null>(null)
  useEffect(()=>()=>controller.current?.abort(),[])
  const queue=orderedSelection(items,selected)
  const writes=queue.some(item=>item.request&&requiresRepeatConfirmation(item.request.method))
  function move(index:number,direction:number){
    setItems(old=>{const next=[...old];const target=index+direction;if(target<0||target>=next.length)return old;[next[index],next[target]]=[next[target],next[index]];return next})
  }
  async function start(){
    if(!enabled||running||!queue.length||queue.length>10||queue.some(i=>!i.request)||writes&&!confirmed)return
    const runItems=[...queue]
    const signal=new AbortController()
    controller.current=signal
    setResults([]);setRunning(true);setStarted(true);setStatus('Running…')
    try{
      for(const [index,item] of runItems.entries()){
        if(index>0)await runDelay(1000,signal.signal)
        if(signal.signal.aborted)break
        setStatus('Running '+(index+1)+'/'+runItems.length+': '+item.name)
        let result:CollectionRunResult
        try{
          const response=await executeRequest(item.request!,workspaceId,signal.signal)
          if(signal.signal.aborted)break
          result={item,response,tests:evaluateAssertions(item.assertions,response)}
        }catch(cause){
          if(signal.signal.aborted)break
          result={item,error:cause instanceof Error?cause.message:'Request failed.',tests:[]}
        }
        setResults(previous=>[...previous,result]);onResult(result)
        if(result.error||result.response?.error||result.response?.statusCode===429){setStatus('Stopped after a transport error or rate limit.');return}
      }
      setStatus(signal.signal.aborted?'Cancelled. Completed requests are not undone.':'Run completed.')
    }catch{setStatus(signal.signal.aborted?'Cancelled. Completed requests are not undone.':'Run interrupted.')}
    finally{controller.current=null;setRunning(false)}
  }
  const passed=results.filter(r=>!r.error&&r.response&&!r.response.error&&r.response.statusCode<400&&r.tests.every(t=>t.passed)).length
  const testCount=results.reduce((n,r)=>n+r.tests.length,0)
  const testPass=results.reduce((n,r)=>n+r.tests.filter(t=>t.passed).length,0)
  return <div className="modal-overlay"><section role="dialog" aria-modal="true" aria-label="Collection runner" className="settings-modal runner-modal collection-run-modal">
    <div className="modal-header"><div><h2>Collection runner</h2><p>{name}</p></div><button className="icon-button" aria-label="Close collection runner" disabled={running} onClick={onClose}><X size={19}/></button></div>
    <p className="help-text">Run up to 10 requests sequentially using the current environment. Each actual response runs its configured tests. A one-second pause between requests avoids overlapping traffic. Select and reorder requests before starting.</p>
    <div className="collection-run-list">{items.length?items.map((item,index)=><div key={item.id} className="collection-run-row"><label><input type="checkbox" checked={selected.has(item.id)} disabled={running||(!selected.has(item.id)&&(!item.request||selected.size>=10))} onChange={e=>{setSelected(old=>{const next=new Set(old);if(e.target.checked)next.add(item.id);else next.delete(item.id);return next});setConfirmed(false)}}/><span><b className={'method-'+item.method}>{item.method}</b> {item.name}{item.error&&<small>{item.error}</small>}</span></label><button className="icon-button" aria-label={'Move '+item.name+' up'} disabled={running||index===0} onClick={()=>move(index,-1)}><ArrowUp size={15}/></button><button className="icon-button" aria-label={'Move '+item.name+' down'} disabled={running||index===items.length-1} onClick={()=>move(index,1)}><ArrowDown size={15}/></button></div>):<p className="help-text">This collection has no requests.</p>}</div>
    {writes&&<label className="runner-confirm"><input type="checkbox" checked={confirmed} disabled={running} onChange={e=>setConfirmed(e.target.checked)}/> I authorize execution of all selected requests, including write methods that may modify data.</label>}
    {started&&<div className="runner-results"><b role="status">{status}</b><p className="help-text">{results.length} completed · {passed} passed · {results.length-passed} failed · {testPass}/{testCount} tests passed</p>{results.map((r,i)=><div className="test-result" key={i}><b className={!r.error&&r.response&&!r.response.error&&r.response.statusCode<400&&r.tests.every(t=>t.passed)?'runner-good':'runner-bad'}>{r.response?.statusCode??'Error'}</b><span>{r.item.name}<small>{r.error??r.response?.error??((r.response?.elapsedMs??0).toFixed(1)+' ms · '+r.tests.filter(t=>t.passed).length+'/'+r.tests.length+' tests passed')}</small></span></div>)}</div>}
    <div className="runner-actions">{running?<button className="runner-stop" onClick={()=>controller.current?.abort()}>Cancel run</button>:<><button className="small-button" onClick={onClose}>Close</button><button className="primary" disabled={!enabled||!queue.length||queue.length>10||writes&&!confirmed} onClick={()=>void start()}><Play size={14}/> Run {queue.length} requests</button></>}</div>
  </section></div>
}
