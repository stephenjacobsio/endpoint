import { useState } from 'react'
import { Copy, Code2 } from 'lucide-react'
import type { RestRequest } from './rest-api'
import { codeRequest,generateRequestCode } from './request-code'
import type { CodeLanguage } from './request-code'
export function RequestCode({request,diagnostic}:{request?:RestRequest;diagnostic:string}) {
  const [language,setLanguage]=useState<CodeLanguage>('curl')
  const [include,setInclude]=useState(false)
  const [message,setMessage]=useState('')
  const code=request?generateRequestCode(codeRequest(request,include),language):''
  return <div className="pane-content notes-editor"><div className="subheading"><b><Code2 size={14}/> Request code</b><label className="body-language">Language<select value={language} aria-label="Code language" onChange={e=>setLanguage(e.target.value as CodeLanguage)}><option value="curl">cURL</option><option value="javascript">JavaScript Fetch</option><option value="csharp">C# HttpClient</option><option value="python">Python Requests</option></select></label></div>
    {!request?<p className="help-text">{diagnostic||'Enter a request URL first.'}</p>:<>
      <label className="runner-confirm"><input type="checkbox" checked={include} onChange={e=>{setInclude(e.target.checked);setMessage('')}}/> Include actual request values (may contain credentials or private data)</label>
      <textarea aria-label="Generated request code" spellCheck={false} readOnly value={code}/>
      <div className="editor-actions"><button className="small-button" onClick={async()=>{try{await navigator.clipboard.writeText(code);setMessage('Copied')}catch{setMessage('Clipboard unavailable; select and copy the code manually.')}}}><Copy size={13}/> Copy code</button><small role="status">{message}</small></div>
      <p className="help-text">{include?'Review the code before sharing. It contains resolved values and is not executed by Endpoint.':'Path, query values, body and nonstandard headers are replaced with placeholders. Enable actual values for runnable code.'} {language==='javascript'?'Browsers may restrict cross-origin requests and certain headers.':language==='python'?'Python Requests may combine duplicate header names.':''}</p>
    </>}
  </div>
}
