import { Plus, X } from 'lucide-react'
import type { EnvironmentVariable } from './templates'
export function EnvironmentEditor({name, baseUrl, rows, onBaseUrl, onRows, diagnostic}:{
  name:string; baseUrl:string; rows:EnvironmentVariable[]
  onBaseUrl:(value:string)=>void
  onRows:(value:EnvironmentVariable[])=>void
  diagnostic?:string
}) {
  function updateRow(index:number, field:keyof EnvironmentVariable, value:string){
    onRows(rows.map((row,i)=>i===index?{...row,[field]:value}:row))
  }
  return <div className="environment-edit">
    <label htmlFor="environment-base-url">Base URL for {name}</label>
    <input id="environment-base-url" value={baseUrl} maxLength={4096} onChange={e=>onBaseUrl(e.target.value)} />
    <div className="environment-variables-title"><b>Variables</b><button className="small-button" disabled={rows.length>=64} onClick={()=>onRows([...rows,{name:'',value:''}])}><Plus size={12}/> Add</button></div>
    {rows.map((row,i)=><div key={i} className="environment-variable-row">
      <input aria-label={'Variable '+(i+1)+' name'} placeholder="key" maxLength={128} value={row.name} onChange={e=>updateRow(i,'name',e.target.value)}/>
      <input aria-label={'Variable '+(i+1)+' value'} placeholder="value" maxLength={32768} value={row.value} onChange={e=>updateRow(i,'value',e.target.value)}/>
      <button className="icon-button" aria-label={'Remove variable '+(i+1)} onClick={()=>onRows(rows.filter((_,j)=>j!==i))}><X size={13}/></button>
    </div>)}
    {diagnostic&&<p className="environment-diagnostic" role="status">{diagnostic}</p>}
    <p className="help-text">Use {'{{baseUrl}}'} or {'{{variableName}}'} in the URL, query, enabled headers or body. Save stores these variables in the encrypted local workspace; exports sanitize credential values. Never enter secrets in demo mode.</p>
  </div>
}
