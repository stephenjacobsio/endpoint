import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { KeyValue } from './rest-api'
import { parseKeyValues,serializeKeyValues } from './bulk-edit'
export function KeyValueEditor({kind,title,rows,onChange,help}:{kind:'parameter'|'header';title:string;rows:KeyValue[];onChange:(update:(previous:KeyValue[])=>KeyValue[])=>void;help:string}) {
  const [bulk,setBulk]=useState(false)
  const [text,setText]=useState('')
  const [error,setError]=useState('')
  function enableBulk(){
    try{setText(serializeKeyValues(rows));setError('');setBulk(true)}
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to open bulk editor.')}
  }
  function apply(){
    try{const parsed=parseKeyValues(text);onChange(()=>parsed);setBulk(false);setError('')}
    catch(cause){setError(cause instanceof Error?cause.message:'Invalid fields.')}
  }
  const label=kind==='header'?'Header':'Parameter'
  return <div className="pane-content"><div className="subheading"><b>{title}</b><div className="editor-actions">{!bulk&&<><button className="small-button" onClick={enableBulk}>Bulk edit</button><button className="small-button" disabled={rows.length>=50} onClick={()=>onChange(q=>[...q,{key:'',value:'',enabled:true}])}><Plus size={13}/> Add</button></>}</div></div>
    {bulk?<div className="bulk-editor"><textarea aria-label={'Bulk edit '+title} value={text} onChange={e=>setText(e.target.value)} spellCheck={false}/><p className="help-text">One key: value per line. Prefix a line with # and a space to disable it. Apply to replace the table, or cancel to leave it unchanged.</p><div className="editor-actions"><button className="small-button" onClick={()=>{setBulk(false);setError('')}}>Cancel</button><button className="small-button" onClick={apply}>Apply</button></div></div>:<div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{rows.map((q,i)=><div className="kv-grid" key={i}><input aria-label={'Enable '+kind+' '+(i+1)} type="checkbox" checked={q.enabled} onChange={e=>onChange(prev=>prev.map((p,j)=>j===i?{...p,enabled:e.target.checked}:p))}/><input aria-label={label+' key '+(i+1)} value={q.key} placeholder="Key" maxLength={128} onChange={e=>onChange(prev=>prev.map((p,j)=>j===i?{...p,key:e.target.value}:p))}/><input aria-label={label+' value '+(i+1)} value={q.value} placeholder="Value" maxLength={4096} onChange={e=>onChange(prev=>prev.map((p,j)=>j===i?{...p,value:e.target.value}:p))}/><button className="icon-button" aria-label={'Remove '+kind+' '+(i+1)} onClick={()=>onChange(p=>p.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}</div>}
    {error&&<p className="rest-error" role="alert">{error}</p>}<p className="help-text">{help}</p></div>
}
