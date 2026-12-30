import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { AuthType, RequestAuth } from './request-auth'

export function AuthEditor({auth,onChange,publicDemo}:{auth?:RequestAuth;onChange:(auth:RequestAuth)=>void;publicDemo:boolean}) {
  const current=auth??{type:'none'}
  const [reveal,setReveal]=useState(false)
  const field=(label:string, key:'username'|'key'|'value', secret=false)=><label className="request-field">{label}<div className="auth-field"><input aria-label={label} type={secret&&!reveal?'password':'text'} autoComplete="off" spellCheck={false} maxLength={key==='key'?128:4096} value={current[key]??''} onChange={e=>onChange({...current,[key]:e.target.value})}/>{secret&&<button type="button" className="icon-button" aria-label={reveal?'Hide credential':'Show credential'} onClick={()=>setReveal(!reveal)}>{reveal?<EyeOff size={16}/>:<Eye size={16}/>}</button>}</div></label>
  return <div className="pane-content auth-editor"><div className="subheading"><b>Authentication</b><ShieldCheck size={16}/></div>
    <label className="request-field">Type<select aria-label="Authentication type" value={current.type} disabled={publicDemo} onChange={e=>{setReveal(false);onChange({type:e.target.value as AuthType})}}><option value="none">No Auth</option><option value="bearer">Bearer token</option><option value="basic">Basic Auth</option><option value="apiKey">API key</option></select></label>
    {publicDemo?<p className="help-text">For security, credentials are disabled on the public demo. Use a self-hosted instance.</p>:<>
      {current.type==='none'&&<p className="help-text">No generated authentication. Additional headers are still sent as configured.</p>}
      {current.type==='bearer'&&field('Token','value',true)}
      {current.type==='basic'&&<>{field('Username','username')}{field('Password','value',true)}</>}
      {current.type==='apiKey'&&<>{field('Key name','key')}{field('Key value','value',true)}<label className="request-field">Add to<select aria-label="API key location" value={current.location??'header'} onChange={e=>onChange({...current,location:e.target.value as 'header'|'query'})}><option value="header">Header</option><option value="query">Query parameter</option></select></label></>}
      {current.type!=='none'&&<p className="help-text">Use environment variables in double braces instead of entering raw credentials. Auth is applied when sending; exports omit these settings and credentials. Query keys may be logged by the target server.</p>}
    </>}
  </div>
}
