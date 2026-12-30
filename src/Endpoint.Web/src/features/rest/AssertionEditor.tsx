import { Plus, X } from 'lucide-react'
import type { RequestAssertion,AssertionType } from './assertions'
export function AssertionEditor({assertions,onChange}:{assertions:RequestAssertion[];onChange:(assertions:RequestAssertion[])=>void}){
  const replace=(index:number,change:Partial<RequestAssertion>)=>onChange(assertions.map((a,i)=>i===index?{...a,...change}:a))
  return <div className="pane-content"><div className="subheading"><b>Response tests</b><button className="small-button" disabled={assertions.length>=20} onClick={()=>onChange([...assertions,{type:'status',key:'',expected:'200'}])}><Plus size={13}/> Add test</button></div><p className="help-text">Tests run on the real response when you send a request. No scripts are executed.</p>
    {!assertions.length&&<p className="help-text">No tests configured.</p>}
    {assertions.map((a,i)=><div key={i} className="assertion-row"><div className="assertion-top"><select aria-label={'Test type '+(i+1)} value={a.type} onChange={e=>replace(i,{type:e.target.value as AssertionType,key:'',expected:''})}><option value="status">Status equals</option><option value="time">Time at most (ms)</option><option value="header">Header contains</option><option value="body">Body contains</option><option value="json">JSON value equals</option></select><button className="icon-button" aria-label={'Remove test '+(i+1)} onClick={()=>onChange(assertions.filter((_,j)=>j!==i))}><X size={14}/></button></div>
      {(a.type==='header'||a.type==='json')&&<input aria-label={'Test key '+(i+1)} placeholder={a.type==='header'?'Header name':'JSON Pointer (empty = root)'} maxLength={512} value={a.key} onChange={e=>replace(i,{key:e.target.value})}/>}
      <input aria-label={'Test expected value '+(i+1)} placeholder={a.type==='json'?'Expected JSON value':'Expected value'} maxLength={4096} value={a.expected} onChange={e=>replace(i,{expected:e.target.value})}/>
    </div>)}
  </div>
}
