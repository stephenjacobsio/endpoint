import { useActiveWorkspaceId } from '../organization/account-workspaces'
import { useEffect, useRef, useState } from 'react'
import { Braces, ChevronRight, CircleHelp, Database, Plus, Save, Trash2, Unplug, X } from 'lucide-react'
import type { Theme } from '../../types/workspace'
import { connectServer, disconnectServer } from './mcp-api'
import type { McpConnection, McpServer } from './mcp-api'
import { useMcpServers } from './useMcpServers'
import { McpInspector } from './McpInspector'
import './mcp.css'
type ConfirmAction='delete'|'reload'
export function McpWorkspace({demoMode,publicDemo,visible,showSidebar,showProtocol,networkReady,theme,onDirtyChange,onBusyChange}:{
  demoMode:boolean;publicDemo:boolean;visible:boolean;showSidebar:boolean;showProtocol:boolean;networkReady:boolean;theme:Theme
  onDirtyChange:(dirty:boolean)=>void;onBusyChange:(busy:boolean)=>void
}){
  const workspaceId = useActiveWorkspaceId()
  const store=useMcpServers(demoMode,visible)
  const [selectedId,setSelectedId]=useState('')
  const [connection,setConnection]=useState<McpConnection>()
  const [connectedId,setConnectedId]=useState('')
  const [working,setWorking]=useState('')
  const [operationBusy,setOperationBusy]=useState(false)
  const [error,setError]=useState('')
  const [confirmation,setConfirmation]=useState<ConfirmAction|null>(null)
  const selected=store.servers.find(s=>s.id===selectedId)??store.servers[0]
  const sessionRef=useRef<string|null>(null)
  useEffect(()=>{onDirtyChange(store.dirty)},[store.dirty,onDirtyChange])
  useEffect(()=>{onBusyChange(store.saving||!!working||operationBusy)},[store.saving,working,operationBusy,onBusyChange])
  useEffect(()=>()=>{if(sessionRef.current)void disconnectServer(sessionRef.current,workspaceId).catch(()=>{})},[])
  useEffect(()=>{
    if(!confirmation)return
    const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape')setConfirmation(null)}
    window.addEventListener('keydown',dismiss);return()=>window.removeEventListener('keydown',dismiss)
  },[confirmation])
  const locked=!!connection||!!working||store.loading||store.saving
  const canConnect=!demoMode&&!publicDemo&&networkReady&&store.loaded&&!store.dirty&&!store.conflict&&!!selected&&!locked
  function update(change:Partial<McpServer>){
    if(!selected||locked)return
    setError('')
    store.setServers(old=>old.map(server=>server.id===selected.id?{...server,...change}:server))
  }
  function create(){
    if(locked||store.servers.length>=20)return
    let index=1;let name='New MCP server'
    while(store.servers.some(s=>s.name.toLowerCase()===name.toLowerCase()))name='New MCP server '+(++index)
    const id=crypto.randomUUID()
    store.setServers(old=>[...old,{id,name,url:'',headers:[]}]);setSelectedId(id);setError('')
  }
  function checkConfigs(){
    const names=new Set<string>()
    for(const server of store.servers){
      const name=server.name.trim().toLowerCase()
      if(!name)throw new Error('Server names are required.')
      if(names.has(name))throw new Error('Server names must be unique.')
      names.add(name)
      let url:URL
      try{url=new URL(server.url)}catch{throw new Error('Every server requires an absolute HTTP or HTTPS URL.')}
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)throw new Error('Server URLs must be HTTP/S without credentials or fragments.')
    }
    if(new TextEncoder().encode(JSON.stringify(store.servers)).length>256*1024)throw new Error('Server configurations exceed 256 KiB.')
  }
  async function save(){
    try{checkConfigs();setError('');await store.save()}
    catch(cause){setError(cause instanceof Error?cause.message:'Unable to save servers.')}
  }
  async function connect(){
    if(!canConnect||!selected)return
    setWorking('Connecting');setError('')
    try{
      const info=await connectServer(selected.id,workspaceId)
      sessionRef.current=info.connectionId;setConnection(info);setConnectedId(selected.id)
    }catch(cause){setError(cause instanceof Error?cause.message:'Connection failed.')}
    finally{setWorking('')}
  }
  async function disconnect(){
    if(!connection||working||operationBusy)return
    setWorking('Disconnecting');setError('')
    try{await disconnectServer(connection.connectionId,workspaceId);sessionRef.current=null;setConnection(undefined);setConnectedId('')}
    catch(cause){
      const status=(cause as {status?:number})?.status
      if(status===404||status===410){sessionRef.current=null;setConnection(undefined);setConnectedId('')}
      else setError(cause instanceof Error?cause.message:'Unable to disconnect.')
    }finally{setWorking('')}
  }
  function expired(){
    sessionRef.current=null;setConnection(undefined);setConnectedId('');setError('Connection expired or closed. Connect again to rediscover the server.')
  }
  function confirm(){
    const action=confirmation;setConfirmation(null)
    if(action==='reload'){setError('');void store.reload()}
    else if(action==='delete'&&selected){store.setServers(old=>old.filter(server=>server.id!==selected.id));setSelectedId('');setError('')}
  }
  function reload(){if(store.dirty)setConfirmation('reload');else void store.reload()}
  return <div className="mcp-shell" hidden={!visible}>
    {showSidebar&&<aside className="sidebar mcp-sidebar"><div className="sidebar-title"><span>MCP SERVERS</span><button className="icon-button" title="New MCP server" aria-label="New MCP server" disabled={locked||!store.loaded||store.servers.length>=20} onClick={create}><Plus size={16}/></button></div>
      <div className="mcp-server-list">{store.servers.map(server=><button className={'server-row '+(selected?.id===server.id?'active':'')} key={server.id} disabled={locked&&selected?.id!==server.id} onClick={()=>{setSelectedId(server.id);setError('')}}><div className="server-icon"><Braces size={17}/></div><div><b>{server.name}</b><small>{server.url||'No URL'}</small></div><span className={'status-dot '+(connectedId===server.id?'green':'muted')}/></button>)}</div>
      {!store.servers.length&&<div className="empty-sidebar"><Database size={28}/><b>{store.loading?'Loading servers…':'No server configurations'}</b><p>Create a local server configuration.</p></div>}
      <button className="new-request" onClick={create} disabled={locked||!store.loaded||store.servers.length>=20}><Plus size={15}/> New server</button>
      <div className="sidebar-note"><span className="tiny-dot"/> PRIVATE CONFIGURATIONS <p>Saved locally, encrypted at rest. Never share credentials or enter secrets in demo mode.</p></div>
      <div className="sidebar-foot"><div className="workspace-indicator"><span className="workspace-cube"><Braces size={15}/></span><div><b>MCP workspace</b><small>{demoMode?'Demo · not saved':'Streamable HTTP'}</small></div></div></div>
    </aside>}
    <main className="main-area">
      <div className="breadcrumb"><span><Braces size={17}/></span><span>MCP workspace</span><ChevronRight size={13}/><b>{selected?.name??'Server configurations'}</b><div className="breadcrumb-right mcp-save-actions"><span className={'save-state '+(store.dirty?'dirty':'')}><span className={'status-dot '+(store.dirty?'amber':store.loaded?'green':'muted')}/>{demoMode?'Demo only':store.loading?'Loading…':store.saving?'Saving…':store.conflict?'Conflict':store.dirty?'Unsaved':'Saved'}</span><button className="small-button" disabled={demoMode||!networkReady||locked||!store.dirty||store.conflict} onClick={()=>void save()}><Save size={13}/> Save servers</button><button className="small-button" disabled={demoMode||locked} onClick={reload}>Reload</button></div></div>
      {publicDemo&&<div className="workspace-state-banner" role="note">MCP configurations can be saved here, but connections and tool calls are disabled on the public site. Self-host Endpoint to connect to real MCP servers.</div>}
      {(error||store.error)&&<div className="workspace-state-banner" role="alert">{error||store.error}{store.conflict&&<button className="small-button" onClick={reload}>Reload server configs</button>}</div>}
      <div className="mcp-workspace mcp-live-workspace">
        {!selected?<div className="main-empty"><Database size={32}/><h2>{store.loading?'Loading servers…':'Add an MCP server'}</h2><p>Configure a Streamable HTTP endpoint and explicitly connect to discover its capabilities.</p><button className="primary" disabled={locked||!store.loaded} onClick={create}><Plus size={15}/> Create server</button></div>:<>
          <div className="mcp-overview"><div className="mcp-symbol"><Braces size={32}/></div><div><div className="eyebrow">MODEL CONTEXT PROTOCOL</div><h1>{selected.name}</h1><p>Connect directly with the official MCP SDK. No AI API or LLM required.</p></div><span className="disconnected"><span className={'status-dot '+(connection?'green':working?'amber':'muted')}/> {working|| (connection?'Connected':'Disconnected')}</span></div>
          <div className="mcp-connection mcp-connection-live">
            <div className="mcp-connection-header"><label className="mcp-field">Server name<input aria-label="MCP server name" maxLength={100} value={selected.name} disabled={locked} onChange={e=>update({name:e.target.value})}/></label><button className="small-button danger-text" disabled={locked} title="Delete server configuration" onClick={()=>setConfirmation('delete')}><Trash2 size={13}/> Delete</button></div>
            <label className="mcp-endpoint-label">SERVER ENDPOINT</label><div className="mcp-address"><span className="transport">HTTP</span><input aria-label="MCP server endpoint" value={selected.url} maxLength={4096} disabled={locked} onChange={e=>update({url:e.target.value})}/>{connection?<button className="send-button" disabled={!!working||operationBusy} onClick={()=>void disconnect()}>Disconnect <Unplug size={16}/></button>:<button className="send-button" disabled={!canConnect} title={publicDemo?'Self-host Endpoint to connect':demoMode?'Sign in to connect':store.dirty?'Save servers first':'Connect to MCP server'} onClick={()=>void connect()}>Connect <Unplug size={16}/></button>}</div>
            <div className="mcp-subline"><span><span className="status-dot violet"/>Streamable HTTP</span><span>{publicDemo?'Public site · connection disabled':demoMode?'Preview · connection disabled':store.dirty?'Save changes before connecting':connection?'SDK connection established':'Connect requires saved configuration'}</span></div>
            <details className="mcp-server-headers"><summary>Request headers <span className="pill">{selected.headers.filter(h=>h.enabled).length} enabled</span></summary><p className="help-text">Headers are encrypted when saved. Your server may require authorization. Never share secrets or enter them in preview mode.</p>
              <div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{selected.headers.map((header,i)=><div className="kv-grid" key={i}><input disabled={locked} type="checkbox" aria-label={'Enable MCP header '+(i+1)} checked={header.enabled} onChange={e=>update({headers:selected.headers.map((h,j)=>j===i?{...h,enabled:e.target.checked}:h)})}/><input disabled={locked} aria-label={'MCP header '+(i+1)+' key'} value={header.key} maxLength={128} onChange={e=>update({headers:selected.headers.map((h,j)=>j===i?{...h,key:e.target.value}:h)})}/><input disabled={locked} type={/authorization|token|secret|key|cookie/i.test(header.key)?'password':'text'} aria-label={'MCP header '+(i+1)+' value'} value={header.value} maxLength={4096} onChange={e=>update({headers:selected.headers.map((h,j)=>j===i?{...h,value:e.target.value}:h)})}/><button className="icon-button" disabled={locked} aria-label={'Remove MCP header '+(i+1)} onClick={()=>update({headers:selected.headers.filter((_,j)=>j!==i)})}><X size={14}/></button></div>)}</div>
              <button className="small-button" disabled={locked||selected.headers.length>=50} onClick={()=>update({headers:[...selected.headers,{key:'',value:'',enabled:true}]})}><Plus size={13}/> Add header</button>
            </details>
          </div>
          {connection?<McpInspector key={connection.connectionId} connection={connection} theme={theme} showProtocol={showProtocol} networkReady={networkReady&&!working} onExpired={expired} onBusy={setOperationBusy}/>:<div className="mcp-panel"><nav className="section-tabs mcp-tabs" aria-label="MCP inspector">{['Tools','Resources','Prompts','Capabilities','Protocol'].map(tab=><button className={tab==='Tools'?'active':''} disabled key={tab}>{tab}</button>)}</nav><div className="mcp-empty"><div className="mcp-empty-icon"><Braces size={30}/></div><div className="eyebrow">AWAITING CONNECTION</div><h2>Discover your server's capabilities</h2><p>{publicDemo?'No trusted MCP server is configured for the public site. Self-host Endpoint to discover real capabilities.':demoMode?'Sign in to save configurations and connect to a real MCP server.':'Save the configuration and press Connect. Tools, resources, prompts and protocol metadata will be discovered through the SDK.'}</p><span className="mcp-roadmap-tag"><CircleHelp size={14}/> No tool calls run automatically</span></div></div>}
        </>}
      </div>
    </main>
    {confirmation&&<div className="modal-overlay" onClick={()=>setConfirmation(null)}><section className="settings-modal organization-modal" role="dialog" aria-modal="true" aria-label={confirmation==='delete'?'Delete MCP server':'Reload MCP servers'} onClick={e=>e.stopPropagation()}><div className="modal-header"><h2>{confirmation==='delete'?'Delete server configuration?':'Discard unsaved server changes?'}</h2><button className="icon-button" aria-label="Close confirmation" onClick={()=>setConfirmation(null)}><X size={18}/></button></div><p className="organization-warning">{confirmation==='delete'?'Remove '+selected?.name+' from this workspace. The change is persisted only after Save servers.':'Reloading replaces unsaved server configurations with the saved revision.'}</p><div className="organization-actions"><button className="small-button" onClick={()=>setConfirmation(null)}>Cancel</button><button className="danger-button" onClick={confirm}>{confirmation==='delete'?'Delete configuration':'Discard and reload'}</button></div></section></div>}
  </div>
}
