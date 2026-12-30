import { ArrowDownToLine, Braces, ChevronDown, CircleHelp, Clock3, Copy, Terminal } from 'lucide-react'
import { useState } from 'react'
import { LazyEditor } from './LazyEditor'
import type { EditorLanguage } from './MonacoTextEditor'
import type { Theme } from '../../types/workspace'
import type { RestResponse } from './rest-api'
import type { AssertionResult } from './assertions'

function formatJson(body: string): string | null {
  try { return JSON.stringify(JSON.parse(body), null, 2) } catch { return null }
}
export function ResponseViewer({theme,response, pending, error, cancelled, testResults, section, onSection}: {
  theme: Theme; response?: RestResponse; pending?: boolean; error?: string; cancelled?:boolean; testResults?:AssertionResult[]
  section: string; onSection: (s:string)=>void
}) {
  const [headerSearch,setHeaderSearch]=useState('')
  const [copyState,setCopyState]=useState('')
  async function copyResponse(){try{await navigator.clipboard.writeText(section==='Headers'?(response?.headers??[]).map(h=>h.key+': '+h.value).join('\n'):code);setCopyState('Copied')}catch{setCopyState('Copy failed')}}
  function downloadResponse(){const blob=new Blob([body],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='endpoint-response.'+(formatted!==null?'json':'txt');link.click();setTimeout(()=>URL.revokeObjectURL(url),500)}
  const body = response?.body ?? ''
  const formatted = formatJson(body)
  const type = response?.headers.find(h=>h.key.toLowerCase()==='content-type')?.value ?? (formatted ? 'application/json' : 'text/plain')
  const code = section === 'Pretty' && formatted !== null ? formatted : body
  const language:EditorLanguage=section==='Raw'?'plaintext':formatted!==null||type.includes('json')?'json':type.includes('xml')?'xml':type.includes('html')?'html':'plaintext'
  const visibleHeaders=(response?.headers??[]).filter(header=>(header.key+': '+header.value).toLowerCase().includes(headerSearch.toLowerCase()))
  const responseStatus = pending ? 'Sending…' : cancelled?'Cancelled':error ? 'Request failed' : response?.error ? 'Request failed' : response ? `${response.statusCode} ${response.statusText??''}` : 'Not executed'
  const tone = response && !response.error && response.statusCode >= 200 && response.statusCode < 300 ? 'success' : response || error ? 'failure' : 'idle'
  return <section className="editor-pane response-pane">
    <div className="pane-heading"><div><span className="pane-icon violet"><Terminal size={16}/></span><h2>Response</h2></div><span className="example-tag"><span className="tiny-dot"/> {response && response.statusCode > 0 && !response.error ? 'LIVE RESPONSE' : 'RESPONSE VIEWER'}</span></div>
    <div className="response-meta" aria-live="polite"><span className={'response-status '+tone}><span className="response-state-dot"/>{responseStatus}</span><span><Clock3 size={14}/> {response?`${response.elapsedMs.toFixed(1)} ms`:'— ms'}</span><span><ArrowDownToLine size={14}/> {response?`${new TextEncoder().encode(body).length.toLocaleString()} B shown`:'— B'}</span></div>
    <nav className="section-tabs response-tabs" aria-label="Response viewer">{['Pretty','Raw','Preview','Headers','Tests'].map(s=><button key={s} className={section===s?'active':''} onClick={()=>onSection(s)}>{s}</button>)}{response&&section!=='Tests'&&<div className="response-actions"><button title="Copy current response view" aria-label="Copy response" onClick={()=>void copyResponse()}><Copy size={14}/></button><button title="Download response body" aria-label="Download response" disabled={!body} onClick={downloadResponse}><ArrowDownToLine size={14}/></button><small role="status">{copyState}</small></div>}<span className="filetype">{language==='plaintext'?'TEXT':language.toUpperCase()} <ChevronDown size={13}/></span></nav>
    {(error||response?.error)&&<div className="rest-error" role="alert">{error??response?.error}</div>}
    {response?.historyWarning&&<div className="example-notice" role="status"><CircleHelp size={15}/>{response.historyWarning}</div>}
    {response?.truncated&&<div className="example-notice"><CircleHelp size={15}/>Response body was truncated by the server.</div>}
    {section==='Tests' ? <div className="pane-content"><div className="subheading"><b>Test results</b><span>{testResults?.filter(t=>t.passed).length??0}/{testResults?.length??0} passed</span></div>{testResults?.length?testResults.map((test,i)=><div className="test-result" key={i}><b className={test.passed?'runner-good':'runner-bad'}>{test.passed?'PASS':'FAIL'}</b><span>{test.name}<small>{test.detail}</small></span></div>):<p className="help-text">Add response tests in the Request → Tests tab, then send the request.</p>}</div>:section==='Headers' ? <div className="pane-content"><label className="response-header-search"><input aria-label="Filter response headers" placeholder="Filter headers…" value={headerSearch} onChange={e=>setHeaderSearch(e.target.value)}/></label><div className="response-headers">{visibleHeaders.length ? visibleHeaders.map((h,i)=><div key={i}><b>{h.key}</b><span>{h.value}</span></div>) : <p className="help-text">{headerSearch?'No matching headers.':response?'No response headers returned.':'No response headers.'}</p>}</div></div> :
      section==='Preview' && body ? <div className="response-preview"><p className="help-text">Safe text preview. HTML and scripts are never rendered.</p><pre className="safe-preview">{formatted??body}</pre></div> :
      body ? <LazyEditor key={section+language} label="Response body" value={code} theme={theme} language={language} readOnly/> : <div className="main-empty"><Terminal size={32}/><h2>{pending?'Waiting for response…':cancelled?'Request cancelled':response?'Empty response body':'No response yet'}</h2><p>{pending?'Request is running.':cancelled?'The request was cancelled locally. The server may already have processed it.':response?'The server returned no response body.':'Configure your request and press Send to execute it.'}</p></div>}
    <div className="pane-foot"><span><Braces size={13}/> {response?type:'No response'}</span><span>UTF-8</span></div>
  </section>
}
