import { ArrowDownToLine, Braces, ChevronDown, CircleHelp, Clock3, Terminal } from 'lucide-react'
import { useState } from 'react'
import { LazyEditor } from './LazyEditor'
import type { EditorLanguage } from './MonacoTextEditor'
import type { Theme } from '../../types/workspace'
import { exampleResponse } from './sample'
import type { RestResponse } from './rest-api'

function formatJson(body: string): string | null {
  try { return JSON.stringify(JSON.parse(body), null, 2) } catch { return null }
}
export function ResponseViewer({theme,response, pending, error, demoMode, section, onSection}: {
  theme: Theme; response?: RestResponse; pending?: boolean; error?: string; demoMode: boolean
  section: string; onSection: (s:string)=>void
}) {
  const [headerSearch,setHeaderSearch]=useState('')
  const sample = demoMode && !response
  const body = response?.body ?? (sample ? exampleResponse : '')
  const formatted = formatJson(body)
  const type = response?.headers.find(h=>h.key.toLowerCase()==='content-type')?.value ?? (formatted ? 'application/json' : 'text/plain')
  const code = section === 'Pretty' && formatted !== null ? formatted : body
  const language:EditorLanguage=section==='Raw'?'plaintext':formatted!==null||type.includes('json')?'json':type.includes('xml')?'xml':type.includes('html')?'html':'plaintext'
  const visibleHeaders=(response?.headers??[]).filter(header=>(header.key+': '+header.value).toLowerCase().includes(headerSearch.toLowerCase()))
  const responseStatus = pending ? 'Sending…' : error ? 'Request failed' : response?.error ? 'Request failed' : response ? `${response.statusCode} ${response.statusText??''}` : 'Not executed'
  const tone = response && !response.error && response.statusCode >= 200 && response.statusCode < 300 ? 'success' : response || error ? 'failure' : 'idle'
  return <section className="editor-pane response-pane">
    <div className="pane-heading"><div><span className="pane-icon violet"><Terminal size={16}/></span><h2>Response</h2></div><span className="example-tag"><span className="tiny-dot"/> {sample?'EXAMPLE':response?'LIVE RESPONSE':'RESPONSE VIEWER'}</span></div>
    <div className="response-meta" aria-live="polite"><span className={'response-status '+tone}><span className="response-state-dot"/>{responseStatus}</span><span><Clock3 size={14}/> {response?`${response.elapsedMs.toFixed(1)} ms`:'— ms'}</span><span><ArrowDownToLine size={14}/> {response?`${new TextEncoder().encode(body).length.toLocaleString()} B shown`:'— B'}</span></div>
    <nav className="section-tabs response-tabs" aria-label="Response viewer">{['Pretty','Raw','Preview','Headers'].map(s=><button key={s} className={section===s?'active':''} onClick={()=>onSection(s)}>{s}</button>)}<span className="filetype">{language==='plaintext'?'TEXT':language.toUpperCase()} <ChevronDown size={13}/></span></nav>
    {sample&&<div className="example-notice"><CircleHelp size={15}/><div><b>Illustrative response</b><span>Sample data only. No HTTP request has been sent.</span></div></div>}
    {(error||response?.error)&&<div className="rest-error" role="alert">{error??response?.error}</div>}
    {response?.historyWarning&&<div className="example-notice" role="status"><CircleHelp size={15}/>{response.historyWarning}</div>}
    {response?.truncated&&<div className="example-notice"><CircleHelp size={15}/>Response body was truncated by the server.</div>}
    {section==='Headers' ? <div className="pane-content"><label className="response-header-search"><input aria-label="Filter response headers" placeholder="Filter headers…" value={headerSearch} onChange={e=>setHeaderSearch(e.target.value)}/></label><div className="response-headers">{visibleHeaders.length ? visibleHeaders.map((h,i)=><div key={i}><b>{h.key}</b><span>{h.value}</span></div>) : <p className="help-text">{headerSearch?'No matching headers.':response?'No response headers returned.':'No response headers.'}</p>}</div></div> :
      section==='Preview' && body ? <div className="response-preview">{sample?<><div className="coffee-card"><span className="coffee-emoji">☕</span><div><b>CafeLatte</b><p>Valencia, CA</p></div><span className="pill">4.8 / 5</span></div><div className="coffee-card"><span className="coffee-emoji">☕</span><div><b>The Daily Grind</b><p>Stevenson Ranch, CA</p></div><span className="pill">4.6 / 5</span></div></>:<><p className="help-text">Safe text preview. HTML and scripts are never rendered.</p><pre className="safe-preview">{formatted??body}</pre></>}</div> :
      body ? <LazyEditor key={section+language} label="Response body" value={code} theme={theme} language={language} readOnly/> : <div className="main-empty"><Terminal size={32}/><h2>{pending?'Waiting for response…':response?'Empty response body':'No response yet'}</h2><p>{pending?'Request is running.':response?'The server returned no response body.':'Configure your request and press Send to execute it.'}</p></div>}
    <div className="pane-foot"><span><Braces size={13}/> {sample?'application/json (example)':response?type:'No response'}</span><span>UTF-8</span></div>
  </section>
}
