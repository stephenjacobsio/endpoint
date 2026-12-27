import { useCallback,useEffect,useMemo,useState } from 'react'
import { Activity, ArrowLeftRight, ArrowRight, Braces, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Code2, Database, Folder, Globe2, History, Layers3, ListTree, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Plus, Play, Search, Settings2, Sun, Terminal, Unplug, X, Zap } from 'lucide-react'
import type { Health, Method, RequestDraft, Theme, Workspace } from './types/workspace'
import { getHealth, saveTheme } from './services/api'
import { examples } from './features/rest/sample'
import { ResponseViewer } from './features/rest/ResponseViewer'
import { RequestRunner } from './features/rest/RequestRunner'
import { LazyEditor } from './features/rest/LazyEditor'
import type { EditorLanguage } from './features/rest/MonacoTextEditor'
import { EnvironmentEditor } from './features/rest/EnvironmentEditor'
import { RequestName } from './features/rest/RequestName'
import { buildEnvironment, resolveTemplate } from './features/rest/templates'
import type { EnvironmentVariable } from './features/rest/templates'
import { executeRequest, resolveRequestUrl } from './features/rest/rest-api'
import type { KeyValue, RestRequest, RestResponse } from './features/rest/rest-api'
import './features/rest/rest.css'

const methods:Method[]=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']
const methodText=(m:Method)=>m==='DELETE'?'DEL':m
const requestSections=['Params','Headers','Body','Auth','Settings'] as const
type RequestSection=typeof requestSections[number]
interface DraftConfiguration { query: KeyValue[]; headers: KeyValue[]; timeout: number; language: EditorLanguage; requestSection: RequestSection; responseSection: string }
interface Execution { response?: RestResponse; error?: string; pending?: boolean }
type KeyValueUpdate = (previous: KeyValue[]) => KeyValue[]
function defaultConfig(id: string): DraftConfiguration {
  return {query:id==='shops'?[{key:'limit',value:'10',enabled:true},{key:'page',value:'1',enabled:true}]:[],
    headers:[{key:'Accept',value:'application/json',enabled:true}],timeout:15,language:'json',requestSection:'Params',responseSection:'Pretty'}
}
const environments:Record<string,string>={Local:'http://localhost:5000',Staging:'https://staging.example.test',Production:'https://api.example.test'}

interface AppProps {
  accountName?: string
  demoMode?: boolean
  onExit?: () => void | Promise<void>
  exitPending?: boolean
  exitError?: string
}
function App({ accountName, demoMode = false, onExit, exitPending = false, exitError }: AppProps) {
  const [workspace,setWorkspace]=useState<Workspace>('rest')
  const [theme,setTheme]=useState<Theme>(()=>localStorage.getItem('endpoint-theme')==='light'?'light':'dark')
  const [health,setHealth]=useState<Health|null>(null)
  const [healthError,setHealthError]=useState(false)
  const [checking,setChecking]=useState(true)
  const [side,setSide]=useState('collections')
  const [sidebar,setSidebar]=useState(true)
  const [folderOpen,setFolderOpen]=useState(true)
  const [search,setSearch]=useState('')
  const [env,setEnv]=useState('Local')
  const [envOpen,setEnvOpen]=useState(false)
  const [settings,setSettings]=useState(false)
  const [requests,setRequests]=useState<RequestDraft[]>(examples)
  const [tabs,setTabs]=useState(['shops','create'])
  const [active,setActive]=useState('shops')
  const [mcpSection,setMcpSection]=useState('Tools')
  const [mcpServer,setMcpServer]=useState('Endpoint Demo')
  const [split,setSplit]=useState(46)
  const [configs,setConfigs]=useState<Record<string,DraftConfiguration>>({})
  const [executions,setExecutions]=useState<Record<string,Execution>>({})
  const [runner,setRunner]=useState<{draftId:string;request:RestRequest}|null>(null)
  const [environmentUrls,setEnvironmentUrls]=useState(environments)
  const [environmentVariables,setEnvironmentVariables]=useState<Record<string,EnvironmentVariable[]>>({})
  const [renaming,setRenaming]=useState<string|null>(null)

  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('endpoint-theme',theme)},[theme])
  useEffect(()=>{
    const ac=new AbortController()
    const check=async()=>{setChecking(true);try{setHealth(await getHealth(ac.signal));setHealthError(false)}catch{if(!ac.signal.aborted){setHealth(null);setHealthError(true)}}finally{if(!ac.signal.aborted)setChecking(false)}}
    void check();const timer=setInterval(()=>void check(),15000)
    return()=>{ac.abort();clearInterval(timer)}
  },[])
  const draft=requests.find(r=>r.id===active)??requests[0]
  const healthy=health?.status==='healthy'
  const canExecute=!demoMode&&healthy
  const config=configs[draft.id]??defaultConfig(draft.id)
  const query=config.query
  const headers=config.headers
  const execution=executions[draft.id]
  const requestSection=config.requestSection
  const responseSection=config.responseSection
  const updateConfig=(change:Partial<DraftConfiguration>)=>setConfigs(previous=>({...previous,[draft.id]:{...(previous[draft.id]??defaultConfig(draft.id)),...change}}))
  const setRequestSection=(section:RequestSection)=>updateConfig({requestSection:section})
  const setResponseSection=(section:string)=>updateConfig({responseSection:section})
  let environmentDiagnostic=''
  try {buildEnvironment(environmentUrls[env],environmentVariables[env])}catch(cause){environmentDiagnostic=cause instanceof Error?cause.message:'Invalid environment variables.'}
  const setQuery=(update:KeyValueUpdate)=>setConfigs(previous=>{const current=previous[draft.id]??defaultConfig(draft.id);return {...previous,[draft.id]:{...current,query:update(current.query)}}})
  const setHeaders=(update:KeyValueUpdate)=>setConfigs(previous=>{const current=previous[draft.id]??defaultConfig(draft.id);return {...previous,[draft.id]:{...current,headers:update(current.headers)}}})
  const setTimeoutSeconds=(timeout:number)=>setConfigs(previous=>{const current=previous[draft.id]??defaultConfig(draft.id);return {...previous,[draft.id]:{...current,timeout}}})
  let resolvedUrl=''
  let requestDiagnostic=''
  function buildRestRequest():RestRequest {
    if(!Number.isInteger(config.timeout)||config.timeout<1||config.timeout>30)throw new Error('Timeout must be between 1 and 30 seconds.')
    const variables=buildEnvironment(environmentUrls[env],environmentVariables[env])
    const resolve=(value:string)=>resolveTemplate(value,variables)
    const resolvedQuery=query.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const url=resolveRequestUrl(resolve(draft.url),'',resolvedQuery)
    const resolvedHeaders=headers.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const body=['GET','HEAD'].includes(draft.method)?null:draft.body?resolve(draft.body):null
    return {method:draft.method,url,headers:resolvedHeaders,body,timeoutSeconds:config.timeout}
  }
  try{resolvedUrl=buildRestRequest().url}catch(cause){requestDiagnostic=cause instanceof Error?cause.message:'Invalid request.'}
  async function sendRequest(){
    if(!canExecute||execution?.pending)return
    const id=draft.id
    setExecutions(old=>({...old,[id]:{pending:true}}))
    try { const response=await executeRequest(buildRestRequest());setExecutions(old=>({...old,[id]:{response}})) }
    catch(cause){setExecutions(old=>({...old,[id]:{error:cause instanceof Error?cause.message:'Request failed.'}}))}
  }
  function openRequestRunner(){
    try {setRunner({draftId:draft.id,request:buildRestRequest()})}
    catch(cause){setExecutions(old=>({...old,[draft.id]:{error:cause instanceof Error?cause.message:'Invalid request.'}}))}
  }
  const onRunnerResponse=useCallback((response:RestResponse)=>{
    if(runner)setExecutions(old=>({...old,[runner.draftId]:{response}}))
  },[runner])

  const status=checking?'Checking…':healthy?'Connected':healthError?'Backend offline':'Database unavailable'
  const filtered=useMemo(()=>requests.filter(r=>(r.name+' '+r.method+' '+r.url).toLowerCase().includes(search.toLowerCase())),[requests,search])
  function chooseWorkspace(value:Workspace){setWorkspace(value);setSide(value==='rest'?'collections':'servers')}
  function openRequest(id:string){setWorkspace('rest');setActive(id);setTabs(old=>old.includes(id)?old:[...old,id]);setRenaming(null)}
  function closeTab(id:string){const remain=tabs.filter(t=>t!==id);setTabs(remain);if(active===id){setRenaming(null);if(remain.length)setActive(remain[remain.length-1])}}
  function newRequest(){const id=crypto.randomUUID();setRequests(r=>[...r,{id,name:'Untitled request',method:'GET',url:'',description:'Unsaved local draft'}]);setWorkspace('rest');setTabs(t=>[...t,id]);setActive(id);setRenaming(id)}
  function updateDraft(change:Partial<RequestDraft>){setRequests(r=>r.map(item=>item.id===draft.id?{...item,...change}:item))}
  function toggleTheme(){const next=theme==='dark'?'light':'dark';setTheme(next);if(!demoMode&&health?.status==='healthy')void saveTheme(next).catch(()=>{})}
  useEffect(()=>{
    function shortcuts(event:KeyboardEvent){
      if(event.isComposing||event.repeat||runner||settings||renaming)return
      if(workspace==='rest'&&tabs.length>0&&(event.ctrlKey||event.metaKey)&&event.key==='Enter'){
        event.preventDefault();event.stopPropagation()
        if(event.shiftKey)openRequestRunner()
        else void sendRequest()
      }
    }
    window.addEventListener('keydown',shortcuts,true)
    return()=>window.removeEventListener('keydown',shortcuts,true)
  })
  const activeIcon=workspace==='rest'?<Globe2 size={17}/>:<Braces size={17}/>
  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Zap size={21} strokeWidth={2.5} fill="currentColor"/></div><span>endpoint<span className="brand-period">.</span></span><span className="version">PREVIEW</span></div>
      <div className="workspace-switch" aria-label="Workspace">
        <button className={workspace==='rest'?'selected':''} onClick={()=>chooseWorkspace('rest')}><Globe2 size={16}/>REST</button>
        <button className={workspace==='mcp'?'selected':''} onClick={()=>chooseWorkspace('mcp')}><Braces size={16}/>MCP</button>
      </div>
      <div className="top-right">
        <div className="status-pulse" title={health?.checkedAt??'Live API health'}><span className={'status-dot '+(healthy?'green':checking?'amber':'muted')}></span><span>{status}</span></div>
        <div className="separator"/>
        <button className="icon-button" title="Toggle theme" aria-label="Toggle theme" onClick={toggleTheme}>{theme==='dark'?<Sun size={17}/>:<Moon size={17}/>}</button>
        <button className="icon-button" title="Settings" aria-label="Settings" onClick={()=>setSettings(true)}><Settings2 size={17}/></button>
        {demoMode ? <span className="demo-label" title="Example-only preview; not authenticated">UI DEMO</span> : <div className="avatar" title={accountName ?? 'Local owner'}>{(accountName ?? 'EP').slice(0,2).toUpperCase()}</div>}
        {onExit && <button className="icon-button exit-button" aria-label={demoMode?'Exit preview':'Sign out'} title={demoMode?'Exit preview':'Sign out'} disabled={exitPending} onClick={()=>void onExit()}><LogOut size={17}/></button>}
      </div>
    </header>

    {demoMode&&<div className="demo-banner"><CircleHelp size={15}/> Example-only UI preview · not signed in · nothing is saved to the server.</div>}
    {exitError&&<div className="demo-banner" role="alert">{exitError}</div>}
    <div className="workbench">
      <nav className="rail" aria-label="Secondary navigation">
        {(workspace==='rest'?[['collections',Layers3,'Collections'],['environments',ListTree,'Environments'],['history',History,'History']]:[['servers',Database,'Servers'],['history',History,'History']]).map(([id,Icon,label])=>{const I=Icon as typeof Layers3;return <button key={id as string} className={side===id?'active':''} title={label as string} aria-label={label as string} onClick={()=>{setSide(id as string);setSidebar(true)}}><I size={21} strokeWidth={1.7}/></button>})}
        <div className="rail-bottom"><button title="About Endpoint" aria-label="About Endpoint" onClick={()=>setSettings(true)}><CircleHelp size={20}/></button><button title={sidebar?'Collapse sidebar':'Expand sidebar'} aria-label={sidebar?'Collapse sidebar':'Expand sidebar'} onClick={()=>setSidebar(!sidebar)}>{sidebar?<PanelLeftClose size={20}/>:<PanelLeftOpen size={20}/>}</button></div>
      </nav>
      {sidebar&&<aside className="sidebar">
        <div className="sidebar-title"><span>{side==='collections'?'COLLECTIONS':side==='environments'?'ENVIRONMENTS':side==='servers'?'MCP SERVERS':'HISTORY'}</span>{side==='collections'&&<button className="icon-button" title="New request draft" aria-label="New request draft" onClick={newRequest}><Plus size={16}/></button>}</div>
        {side==='collections'&&<>
          <label className="search"><Search size={15}/><input placeholder="Search requests…" value={search} onChange={e=>setSearch(e.target.value)} /></label>
          <div className="collection-label"><button onClick={()=>setFolderOpen(!folderOpen)} aria-expanded={folderOpen}>{folderOpen?<ChevronDown size={15}/>:<ChevronRight size={15}/>}<Folder size={17}/><span>Coffee API</span></button><span className="count">{requests.length}</span></div>
          {folderOpen&&<div className="folder-requests">{filtered.map(r=><button className={'request-item '+(active===r.id?'active':'')} key={r.id} onClick={()=>openRequest(r.id)}><span className={'method method-'+r.method}>{methodText(r.method)}</span><span>{r.name}</span></button>)}</div>}
          <button className="new-request" onClick={newRequest}><Plus size={15}/> New request</button>
          <div className="sidebar-note"><span className="tiny-dot"/> SAMPLE COLLECTION <p>CafeLatte example requests are editable drafts. Execute after signing in. Drafts are kept in memory only.</p></div>
        </>}
        {side==='environments'&&<div className="side-content">
          {Object.entries(environmentUrls).map(([name,url])=><button className={'environment-row '+(env===name?'active':'')} key={name} onClick={()=>setEnv(name)}><span className={'status-dot '+(name==='Local'?'green':name==='Staging'?'amber':'violet')}/><div><b>{name}</b><small>{url}</small></div>{env===name&&<Check size={15}/>}</button>)}
          <EnvironmentEditor name={env} baseUrl={environmentUrls[env]} rows={environmentVariables[env]??[]} diagnostic={environmentDiagnostic}
            onBaseUrl={value=>setEnvironmentUrls(prev=>({...prev,[env]:value}))}
            onRows={rows=>setEnvironmentVariables(prev=>({...prev,[env]:rows}))}/>

        </div>}
        {side==='history'&&<div className="empty-sidebar"><Clock3 size={29}/><b>No execution history</b><p>Persistent execution history is planned for a later milestone. Current responses are kept in each tab.</p></div>}
        {side==='servers'&&<div className="server-list">
          {['Endpoint Demo','Local MCP Server'].map((server,i)=><button key={server} className={'server-row '+(mcpServer===server?'active':'')} onClick={()=>{setMcpServer(server);setMcpSection('Tools')}}><div className="server-icon"><Braces size={17}/></div><div><b>{server}</b><small>{i===0?'Sample configuration':'Local draft'}</small></div><span className="status-dot muted"/></button>)}
          <div className="sidebar-note"><span className="tiny-dot"/> MCP PREVIEW <p>Streamable HTTP and server discovery will use the official C# SDK in a later milestone.</p></div>
        </div>}
        <div className="sidebar-foot"><div className="workspace-indicator"><span className="workspace-cube"><Layers3 size={15}/></span><div><b>My Workspace</b><small>{demoMode?"Demo • Unsaved":"Local • Single owner"}</small></div></div></div>
      </aside>}

      <main className="main-area">
        <div className="breadcrumb"><span>{activeIcon}</span><span>{workspace==='rest'?'REST workspace':'MCP workspace'}</span><ChevronRight size={13}/><b>{workspace==='rest'?'Coffee API':mcpServer}</b><span className="breadcrumb-right"><div className="env-selector"><button className="environment-button" onClick={()=>setEnvOpen(!envOpen)} aria-expanded={envOpen}><span className="status-dot green"/>{env}<ChevronDown size={14}/></button>{envOpen&&<div className="dropdown" role="menu">{Object.keys(environmentUrls).map(e=><button key={e} role="menuitem" onClick={()=>{setEnv(e);setEnvOpen(false)}}>{e}{e===env&&<Check size={14}/>}</button>)}</div>}</div></span></div>
        {workspace==='rest'?<>
          <div className="request-tabs">{tabs.map(id=>{const r=requests.find(item=>item.id===id)!;return <div key={id} className={'request-tab '+(id===active?'active':'')}><button className="tab-title" title={r.name+" · double-click to rename"} onClick={()=>openRequest(id)} onDoubleClick={()=>{openRequest(id);setRenaming(id)}}><span className={'method method-'+r.method}>{methodText(r.method)}</span><span>{r.name}</span></button><button className="tab-close" aria-label={'Close '+r.name} onClick={()=>closeTab(id)}><X size={13}/></button></div>})}<button className="add-tab" aria-label="New request tab" title="New request tab" onClick={newRequest}><Plus size={17}/></button></div>
          {tabs.length===0?<div className="main-empty"><Globe2 size={36}/><h2>No request open</h2><p>Open a request from your collection or create a draft.</p><button className="primary" onClick={newRequest}><Plus size={15}/>New request</button></div>:<>
            <div className="request-header"><div className="request-eyebrow"><RequestName key={draft.id} name={draft.name} editing={renaming===draft.id} onEdit={()=>setRenaming(draft.id)} onSave={name=>{updateDraft({name});setRenaming(null)}} onCancel={()=>setRenaming(null)}/><span className="draft-badge">LOCAL DRAFT</span></div><div className="address-row">
                <select aria-label="HTTP method" value={draft.method} className={'method-select method-'+draft.method} onChange={e=>updateDraft({method:e.target.value as Method})}>{methods.map(m=><option key={m}>{m}</option>)}</select>
                <input aria-label="Request URL" placeholder="Enter an HTTP request URL" value={draft.url} onChange={e=>updateDraft({url:e.target.value})}/>
              <button className="send-button" disabled={!canExecute||execution?.pending} title={demoMode?'Sign in to execute HTTP requests':!canExecute?'Backend unavailable':'Execute HTTP request (Ctrl/Cmd+Enter)'} onClick={()=>void sendRequest()}>{execution?.pending?'Sending…':'Send'} <ArrowRight size={16}/></button></div>
              <div className="resolved-url"><Globe2 size={13}/><span title={requestDiagnostic||resolvedUrl} className={requestDiagnostic?'url-diagnostic':''}>{requestDiagnostic||resolvedUrl||'Enter a request URL'}</span><button className="small-button runner-open" title="Open runner (Ctrl/Cmd+Shift+Enter)" onClick={openRequestRunner} disabled={execution?.pending}><Play size={12}/> Runner</button><span className="milestone">{demoMode?'UI demo · execution disabled':canExecute?'REST execution ready':'Backend unavailable'}</span></div>
            </div>
            <div className="editor-split" style={{gridTemplateColumns:`minmax(280px,${split}fr) 7px minmax(300px,${100-split}fr)`}}>
              <section className="editor-pane request-pane">
                <div className="pane-heading"><div><span className="pane-icon"><Code2 size={16}/></span><h2>Request</h2></div><span className="pane-label">CONFIGURATION</span></div>
                <nav className="section-tabs" aria-label="Request configuration">{requestSections.map(s=><button key={s} className={requestSection===s?'active':''} onClick={()=>setRequestSection(s)}>{s}{s==='Params'&&<small>{query.filter(q=>q.enabled).length}</small>}</button>)}</nav>
                {requestSection==='Params'&&<div className="pane-content"><div className="subheading"><b>Query parameters</b><button className="small-button" onClick={()=>setQuery(q=>[...q,{key:'',value:'',enabled:true}])}><Plus size={13}/> Add</button></div><div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{query.map((q,i)=><div className="kv-grid" key={i}><input aria-label={'Enable parameter '+(i+1)} type="checkbox" checked={q.enabled} onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,enabled:e.target.checked}:p))}/><input aria-label={'Parameter key '+(i+1)} value={q.key} placeholder="Key" onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,key:e.target.value}:p))}/><input aria-label={'Parameter value '+(i+1)} value={q.value} placeholder="Value" onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,value:e.target.value}:p))}/><button className="icon-button" aria-label={'Remove parameter '+(i+1)} onClick={()=>setQuery(p=>p.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}</div><p className="help-text">Enabled query parameters are appended to the resolved URL.</p></div>}
                {requestSection==='Headers'&&<div className="pane-content"><div className="subheading"><b>Request headers</b><button className="small-button" onClick={()=>setHeaders(q=>[...q,{key:'',value:'',enabled:true}])}><Plus size={13}/> Add</button></div><div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{headers.map((q,i)=><div className="kv-grid" key={i}><input aria-label={'Enable header '+(i+1)} type="checkbox" checked={q.enabled} onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,enabled:e.target.checked}:p))}/><input aria-label={'Header key '+(i+1)} value={q.key} placeholder="Key" onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,key:e.target.value}:p))}/><input aria-label={'Header value '+(i+1)} value={q.value} placeholder="Value" onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,value:e.target.value}:p))}/><button className="icon-button" aria-label={'Remove header '+(i+1)} onClick={()=>setHeaders(p=>p.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}</div><p className="help-text">Enabled headers are included when you Send. Header drafts are not persisted.</p></div>}
                {requestSection==='Body'&&<div className="pane-content body-editor-content"><div className="subheading"><b>Request body</b><label className="body-language">Syntax <select aria-label="Request body language" value={config.language} onChange={e=>updateConfig({language:e.target.value as EditorLanguage})}><option value="json">JSON</option><option value="plaintext">Text</option><option value="xml">XML</option><option value="html">HTML</option></select></label></div>
                <LazyEditor key={draft.id} label="Request body" value={draft.body??''} theme={theme} language={config.language} onChange={body=>updateDraft({body})}/>
                <p className="help-text">Diagnostics are advisory. Send intentionally invalid JSON if needed. GET and HEAD requests do not include a body. Ctrl/Cmd+Enter sends; Ctrl/Cmd+Shift+Enter opens the runner.</p></div>}

                {requestSection==='Auth'&&<div className="pane-content"><div className="feature-empty"><Unplug size={26}/><h3>Authentication is planned</h3><p>Dedicated credential management is planned. Configure explicit request headers only if you trust the destination. Never enter secrets in the UI demo.</p></div></div>}
                {requestSection==='Settings'&&<div className="pane-content"><div className="subheading"><b>Execution settings</b></div><label className="timeout-setting">Request timeout (seconds)<input type="number" min={1} max={30} value={Number.isNaN(config.timeout)?'':config.timeout} onChange={e=>setTimeoutSeconds(e.target.valueAsNumber)}/></label><p className="help-text">Timeout is enforced by the local server. Redirects and destinations are subject to server security policy.</p></div>}
                <div className="pane-foot"><span><span className="status-dot muted"/> Draft • not persisted</span><span>{execution?.pending?"Sending…":execution?.response?"Response received":"Not executed"}</span></div>
              </section>
              <div className="splitter" role="separator" tabIndex={0} aria-label="Resize request and response panels" aria-orientation="vertical" onKeyDown={e=>{if(e.key==='ArrowLeft')setSplit(s=>Math.max(30,s-3));if(e.key==='ArrowRight')setSplit(s=>Math.min(70,s+3))}} onPointerDown={e=>{const start=e.clientX;const initial=split;const width=e.currentTarget.parentElement!.clientWidth;e.currentTarget.setPointerCapture(e.pointerId);const el=e.currentTarget;el.onpointermove=ev=>setSplit(Math.min(70,Math.max(30,initial+(ev.clientX-start)/width*100)));el.onpointerup=()=>{el.onpointermove=null;el.onpointerup=null}}}/>
              <ResponseViewer theme={theme} response={execution?.response} error={execution?.error} pending={execution?.pending} demoMode={demoMode} section={responseSection} onSection={setResponseSection}/>
            </div>
          </>}
        </>:<div className="mcp-workspace">
          <div className="mcp-overview"><div className="mcp-symbol"><Braces size={32}/></div><div><div className="eyebrow">MODEL CONTEXT PROTOCOL</div><h1>{mcpServer}</h1><p>Inspect Model Context Protocol servers without an LLM or paid API.</p></div><span className="disconnected"><span className="status-dot muted"/> Disconnected</span></div>
          <div className="mcp-connection"><label>SERVER ENDPOINT</label><div className="mcp-address"><span className="transport">HTTP</span><input aria-label="MCP server endpoint" key={mcpServer} defaultValue={mcpServer==='Endpoint Demo'?'http://localhost:8080/mcp':'http://localhost:3001/mcp'}/><button className="send-button" disabled title="MCP SDK connection is planned">Connect <Unplug size={16}/></button></div><div className="mcp-subline"><span><span className="status-dot muted"/>Streamable HTTP • preview</span><span>Connection planned for the MCP milestone</span></div></div>
          <div className="mcp-panel"><nav className="section-tabs mcp-tabs">{['Tools','Resources','Prompts','Capabilities','Protocol'].map(s=><button key={s} className={mcpSection===s?'active':''} onClick={()=>setMcpSection(s)}>{s}</button>)}</nav>
            <div className="mcp-empty"><div className="mcp-empty-icon">{mcpSection==='Tools'?<Zap size={30}/>:mcpSection==='Resources'?<Folder size={30}/>:mcpSection==='Prompts'?<Terminal size={30}/>:mcpSection==='Capabilities'?<Activity size={30}/>:<ArrowLeftRight size={30}/>}</div><div className="eyebrow">COMING IN THE MCP MILESTONE</div><h2>{mcpSection==='Tools'?'Discover and execute tools':mcpSection==='Resources'?'Explore server resources':mcpSection==='Prompts'?'Inspect MCP prompts':mcpSection==='Capabilities'?'View server capabilities':'Inspect protocol messages'}</h2><p>{mcpSection==='Tools'?'Connect to a configured server to discover its available tools, inspect schemas, and invoke with explicit confirmation.':mcpSection==='Resources'?'Read and inspect resource metadata and content when a server is connected.':mcpSection==='Prompts'?'Browse prompt definitions and retrieve resolved messages.':mcpSection==='Capabilities'?'Inspect negotiated protocol versions and server feature support.':'View redacted connection and JSON-RPC diagnostics when a connection is established.'}</p><span className="mcp-roadmap-tag"><Check size={13}/> Workspace shell ready</span></div>
          </div>
        </div>}
      </main>
    </div>
    <footer className="statusbar"><div><span className="footer-app"><Zap size={12}/> Endpoint v0.3.0</span><span className="footer-divider"/><span><Database size={13}/> PostgreSQL: {healthy?'connected':health?'unavailable':'not connected'}</span></div><div><span>Milestone 3 • REST Editor</span><span className="footer-divider"/><span>{demoMode?"Preview · not authenticated":"Local developer workspace"}</span></div></footer>
    {runner&&<RequestRunner request={runner.request} enabled={canExecute} onClose={()=>setRunner(null)} onResponse={onRunnerResponse}/>}
    {settings&&<div className="modal-overlay" onClick={()=>setSettings(false)}><section className="settings-modal" role="dialog" aria-modal="true" aria-label="Workspace settings" onClick={e=>e.stopPropagation()}><div className="modal-header"><h2>Workspace settings</h2><button className="icon-button" title="Close settings" aria-label="Close settings" onClick={()=>setSettings(false)}><X size={19}/></button></div><div className="setting-row"><div><b>Appearance</b><p>Switch the workspace color theme.</p></div><button className="small-button" onClick={toggleTheme}>{theme==='dark'?<Sun size={16}/>:<Moon size={16}/>} {theme==='dark'?'Light':'Dark'} mode</button></div><div className="setting-row"><div><b>Backend</b><p>{health?.service??'Not connected'} • {health?.version??'frontend preview'}</p></div><span className="pill">{status}</span></div><div className="setting-row"><div><b>Database</b><p>PostgreSQL via EF Core</p></div><span className="pill">{health?.database??'not connected'}</span></div><div className="settings-info"><h3>REST editor and shortcuts</h3><p>Endpoint is a trusted single-owner local app. Signed-in owners can execute HTTP requests and run a bounded sequence. Use Ctrl/Cmd+Enter to send and Ctrl/Cmd+Shift+Enter to open the runner. MCP execution and persistent collections are planned for later.</p></div><button className="primary" onClick={()=>setSettings(false)}>Done</button></section></div>}
  </div>
}
export default App
