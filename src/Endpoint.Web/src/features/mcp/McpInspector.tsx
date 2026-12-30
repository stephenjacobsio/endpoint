import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useEffect, useState } from 'react'
import { Activity, Braces, CircleAlert, CircleHelp, FileText, Play, RefreshCw, Terminal, X, Zap } from 'lucide-react'
import type { Theme } from '../../types/workspace'
import { LazyEditor } from '../rest/LazyEditor'
import { callTool, getPrompt, loadLogs, parseArguments, readResource } from './mcp-api'
import type { McpConnection, McpLog, McpResult } from './mcp-api'

type InspectorTab='Tools'|'Resources'|'Prompts'|'Capabilities'|'Protocol'
const tabs:InspectorTab[]=['Tools','Resources','Prompts','Capabilities','Protocol']
const asText=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value,null,2)??'No content returned.'
interface Confirmation {name:string;args:Record<string,unknown>}
interface ResultView {label:string;result:McpResult}
export function McpInspector({connection,theme,showProtocol,networkReady,onExpired,onBusy}:{
  connection:McpConnection;theme:Theme;showProtocol:boolean;networkReady:boolean;onExpired:()=>void;onBusy:(busy:boolean)=>void
}){
  const workspaceId = useActiveWorkspaceId()
  const [section,setSection]=useState<InspectorTab>('Tools')
  const [toolName,setToolName]=useState(connection.tools[0]?.name??'')
  const [resourceUri,setResourceUri]=useState(connection.resources[0]?.uri??'')
  const [promptName,setPromptName]=useState(connection.prompts[0]?.name??'')
  const [args,setArgs]=useState<Record<string,string>>({})
  const [result,setResult]=useState<ResultView>()
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [logs,setLogs]=useState<McpLog[]>([])
  const [logError,setLogError]=useState('')
  const [logBusy,setLogBusy]=useState(false)
  const tool=connection.tools.find(t=>t.name===toolName)
  const resource=connection.resources.find(r=>r.uri===resourceUri)
  const prompt=connection.prompts.find(p=>p.name===promptName)
  const activeKey=section==='Tools'?'tool:'+toolName:'prompt:'+promptName
  const json=args[activeKey]??'{}'
  useEffect(()=>{if(showProtocol)setSection('Protocol')},[showProtocol])
  useEffect(()=>{
    if(section!=='Protocol')return
    const controller=new AbortController()
    setLogBusy(true);setLogError('')
    void loadLogs(connection.connectionId,controller.signal,workspaceId).then(data=>{if(!controller.signal.aborted)setLogs(data.entries)}).catch(cause=>{if(!controller.signal.aborted)setLogError(cause instanceof Error?cause.message:'Unable to load logs.')}).finally(()=>{if(!controller.signal.aborted)setLogBusy(false)})
    return()=>controller.abort()
  },[section,connection.connectionId])
  useEffect(()=>{
    if(!confirmation)return
    const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape')setConfirmation(null)}
    window.addEventListener('keydown',dismiss);return()=>window.removeEventListener('keydown',dismiss)
  },[confirmation])
  async function perform(label:string,action:()=>Promise<McpResult>){
    if(busy||!networkReady)return
    setBusy(true);onBusy(true);setError('');setResult(undefined)
    try{setResult({label,result:await action()})}
    catch(cause){
      const status=(cause as {status?:number})?.status
      if(status===404||status===410){setError('Connection expired. Reconnect to the server.');onExpired()}
      else setError(cause instanceof Error?cause.message:'MCP operation failed.')
    }finally{setBusy(false);onBusy(false)}
  }
  function openConfirmation(){
    if(!tool||busy||!networkReady)return
    try{setConfirmation({name:tool.name,args:parseArguments(json)});setError('')}
    catch(cause){setError(cause instanceof Error?cause.message:'Invalid arguments.')}
  }
  function acceptTool(){
    if(!confirmation||busy||!networkReady)return
    const invocation=confirmation
    setConfirmation(null)
    void perform('Tool: '+invocation.name,()=>callTool(connection.connectionId,invocation.name,invocation.args,true,workspaceId))
  }
  function retrievePrompt(){
    if(!prompt||busy||!networkReady)return
    try{
      const argumentsObject=parseArguments(json)
      const missing=prompt.arguments?.find(a=>a.required&&!Object.hasOwn(argumentsObject,a.name))
      if(missing)throw new Error('Required prompt argument is missing: '+missing.name)
      for(const value of Object.values(argumentsObject))if(value===null||!['string','number','boolean'].includes(typeof value))throw new Error('Prompt arguments must be strings, numbers or booleans.')
      void perform('Prompt: '+prompt.name,()=>getPrompt(connection.connectionId,prompt.name,argumentsObject,workspaceId))
    }catch(cause){setError(cause instanceof Error?cause.message:'Invalid arguments.')}
  }
  async function refreshLogs(){
    if(logBusy||!networkReady)return
    setLogBusy(true);setLogError('')
    try{setLogs((await loadLogs(connection.connectionId,undefined,workspaceId)).entries)}
    catch(cause){setLogError(cause instanceof Error?cause.message:'Unable to load logs.')}
    finally{setLogBusy(false)}
  }
  const disabled=busy||!networkReady
  return <div className="mcp-panel mcp-discovered">
    <nav className="section-tabs mcp-tabs" aria-label="MCP inspector">{tabs.map(tab=><button key={tab} className={section===tab?'active':''} onClick={()=>{setSection(tab);setError('');setResult(undefined)}}>{tab}{tab==='Tools'&&<small>{connection.tools.length}</small>}{tab==='Resources'&&<small>{connection.resources.length}</small>}{tab==='Prompts'&&<small>{connection.prompts.length}</small>}</button>)}</nav>
    <div className="mcp-inspector-content">
      {connection.truncated&&<div className="example-notice"><CircleAlert size={15}/>Discovery results were truncated by the server.</div>}
      {section==='Tools'&&<><div className="mcp-section-heading"><Zap size={17}/><h2>Discovered tools</h2><span className="pill">{connection.tools.length} available</span></div>
        {connection.tools.length===0?<div className="feature-empty"><Zap size={26}/><h3>No tools exposed</h3><p>This server did not advertise any tools.</p></div>:<>
        <label className="mcp-field">Tool<select aria-label="Discovered tool" value={toolName} onChange={e=>{setToolName(e.target.value);setResult(undefined);setError('')}} disabled={disabled}>{connection.tools.map(t=><option key={t.name}>{t.name}</option>)}</select></label>
        {tool&&<><p className="mcp-untrusted-description">{tool.description||'No description supplied by the server.'}</p><details className="mcp-schema"><summary>Inspect input JSON schema <Braces size={14}/></summary><pre>{asText(tool.inputSchema)}</pre></details><div className="mcp-section-heading mcp-args-heading"><h3>Arguments</h3><span className="pill">JSON object</span></div>
          <div className="mcp-argument-editor"><LazyEditor key={activeKey} label="Tool arguments" value={json} theme={theme} language="json" onChange={value=>setArgs(old=>({...old,[activeKey]:value}))}/></div>
          <div className="mcp-operation-actions"><span><CircleHelp size={14}/> Calls may affect external systems.</span><button className="primary" disabled={disabled} onClick={openConfirmation}><Play size={15}/> Review tool call</button></div></>}
        </>}</>}
      {section==='Resources'&&<><div className="mcp-section-heading"><FileText size={17}/><h2>Discovered resources</h2><span className="pill">{connection.resources.length} available</span></div>
        {connection.resources.length===0?<div className="feature-empty"><FileText size={26}/><h3>No resources exposed</h3><p>The server has not listed any readable resources.</p></div>:<>
        <label className="mcp-field">Resource<select aria-label="Discovered resource" value={resourceUri} onChange={e=>{setResourceUri(e.target.value);setResult(undefined);setError('')}} disabled={disabled}>{connection.resources.map(r=><option key={r.uri} value={r.uri}>{r.name} — {r.uri}</option>)}</select></label>
        {resource&&<div className="mcp-resource-detail"><b>{resource.name}</b><code>{resource.uri}</code>{resource.mimeType&&<span className="pill">{resource.mimeType}</span>}<p className="mcp-untrusted-description">{resource.description??'No description supplied.'}</p></div>}
        <div className="mcp-operation-actions"><span><CircleHelp size={14}/> Resource content is displayed as untrusted text.</span><button className="primary" disabled={disabled||!resource} onClick={()=>resource&&void perform('Resource: '+resource.name,()=>readResource(connection.connectionId,resource.uri,workspaceId))}><FileText size={15}/> Read resource</button></div></>}</>}
      {section==='Prompts'&&<><div className="mcp-section-heading"><Terminal size={17}/><h2>Discovered prompts</h2><span className="pill">{connection.prompts.length} available</span></div>
        {connection.prompts.length===0?<div className="feature-empty"><Terminal size={26}/><h3>No prompts exposed</h3><p>The server did not advertise prompt templates.</p></div>:<>
        <label className="mcp-field">Prompt<select aria-label="Discovered prompt" value={promptName} onChange={e=>{setPromptName(e.target.value);setResult(undefined);setError('')}} disabled={disabled}>{connection.prompts.map(p=><option key={p.name}>{p.name}</option>)}</select></label>
        {prompt&&<><p className="mcp-untrusted-description">{prompt.description??'No description supplied.'}</p>{!!prompt.arguments?.length&&<div className="mcp-prompt-args">{prompt.arguments.map(a=><div key={a.name}><code>{a.name}</code><span className="pill">{a.required?'Required':'Optional'}</span><p>{a.description??''}</p></div>)}</div>}
        <div className="mcp-section-heading mcp-args-heading"><h3>Arguments</h3><span className="pill">JSON object</span></div>
        <div className="mcp-argument-editor"><LazyEditor key={activeKey} label="Prompt arguments" value={json} theme={theme} language="json" onChange={value=>setArgs(old=>({...old,[activeKey]:value}))}/></div>
        <div className="mcp-operation-actions"><span><CircleHelp size={14}/> Retrieve a template; no LLM call is made.</span><button className="primary" disabled={disabled} onClick={retrievePrompt}><Terminal size={15}/> Get prompt</button></div></>}</>}</>}
      {section==='Capabilities'&&<><div className="mcp-section-heading"><Activity size={17}/><h2>Negotiated server capabilities</h2></div><p className="help-text">Actual SDK initialization metadata returned by this MCP server.</p><dl className="mcp-metadata"><div><dt>Server name</dt><dd>{connection.serverName}</dd></div><div><dt>Server version</dt><dd>{connection.serverVersion}</dd></div><div><dt>Protocol version</dt><dd>{connection.protocolVersion??'Not provided'}</dd></div></dl><pre className="mcp-safe-output">{asText(connection.capabilities)}</pre></>}
      {section==='Protocol'&&<><div className="mcp-section-heading"><Activity size={17}/><h2>Protocol activity</h2><button className="small-button" disabled={logBusy||!networkReady} onClick={()=>void refreshLogs()}><RefreshCw size={13}/> Refresh</button></div><p className="help-text">Redacted metadata only. No request or response payloads, headers, arguments, or credentials are logged here.</p>{logError&&<div className="rest-error" role="alert">{logError}</div>}<div className="mcp-log-table"><div className="log-heading"><span>TIME</span><span>OPERATION</span><span>STATUS</span><span>LATENCY</span></div>{logs.map(log=><div key={log.id}><span>{new Date(log.createdAt).toLocaleTimeString()}</span><span>{log.operation}</span><span className={log.status.toLowerCase().includes('error')?'runner-bad':''}>{log.status}</span><span>{Math.round(log.elapsedMs)} ms</span></div>)}</div>{!logs.length&&<p className="help-text">{logBusy?'Loading activity…':'No protocol activity recorded.'}</p>}</>}
      {error&&<div className="rest-error" role="alert">{error}</div>}
      {busy&&<div className="mcp-working" role="status"><span className="auth-spinner"/> Waiting for MCP server…</div>}
      {result&&['Tools','Resources','Prompts'].includes(section)&&<div className="mcp-result"><div className="mcp-section-heading"><Braces size={16}/><h3>{result.label}</h3><span className={'pill '+(result.result.isError?'danger-text':'')}>{result.result.isError?'MCP error':'Response received'}</span></div><div className="example-notice"><CircleAlert size={15}/><div><b>Untrusted server output</b><span>Content is shown as text only. Links, images, markup and instructions are not executed.</span></div></div>{result.result.truncated&&<p className="help-text">Response truncated by the server.</p>}<pre className="mcp-safe-output">{asText(result.result.content)}</pre></div>}
    </div>
    {confirmation&&<div className="modal-overlay" onClick={()=>setConfirmation(null)}><section className="settings-modal mcp-confirm-dialog" role="dialog" aria-modal="true" aria-label="Confirm MCP tool call" onClick={e=>e.stopPropagation()}><div className="modal-header"><h2>Confirm MCP tool call</h2><button className="icon-button" aria-label="Close confirmation" onClick={()=>setConfirmation(null)}><X size={18}/></button></div><p className="organization-warning">This will invoke the selected tool on the connected server. Even read-only-looking tools may have side effects.</p><dl className="mcp-metadata"><div><dt>Server</dt><dd>{connection.serverName}</dd></div><div><dt>Tool</dt><dd>{confirmation.name}</dd></div></dl><h3>Exact arguments</h3><pre className="mcp-safe-output">{asText(confirmation.args)}</pre><div className="organization-actions"><button className="small-button" onClick={()=>setConfirmation(null)}>Cancel</button><button className="primary" disabled={!networkReady||busy} onClick={acceptTool}><Play size={14}/> Confirm and invoke</button></div></section></div>}
  </div>
}
