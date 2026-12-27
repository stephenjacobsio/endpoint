import { useCallback,useEffect,useRef,useState } from 'react'
import { Activity, ArrowLeftRight, ArrowRight, Braces, Check, ChevronDown, ChevronRight, CircleHelp, Code2, Database, Folder, Globe2, History, Layers3, ListTree, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Plus, Play, Save, Settings2, Sun, Terminal, Unplug, X, Zap } from 'lucide-react'
import type { Health, Method, Theme, Workspace } from './types/workspace'
import { getHealth, saveTheme } from './services/api'
import { ResponseViewer } from './features/rest/ResponseViewer'
import { RequestRunner } from './features/rest/RequestRunner'
import { LazyEditor } from './features/rest/LazyEditor'
import type { EditorLanguage } from './features/rest/MonacoTextEditor'
import { EnvironmentEditor } from './features/rest/EnvironmentEditor'
import { RequestName } from './features/rest/RequestName'
import { buildEnvironment, resolveTemplate } from './features/rest/templates'
import { executeRequest, resolveRequestUrl } from './features/rest/rest-api'
import type { KeyValue, RestRequest, RestResponse } from './features/rest/rest-api'
import './features/rest/rest.css'
import { useWorkspace } from './features/organization/useWorkspace'
import { WorkspaceTree } from './features/organization/WorkspaceTree'
import { OrganizationDialog } from './features/organization/OrganizationDialog'
import type { OrganizationAction } from './features/organization/OrganizationDialog'
import { ExchangeDialog } from './features/organization/ExchangeDialog'
import { HistoryPanel } from './features/organization/HistoryPanel'
import { deleteItem, folderPath, moveRequest, renameItem } from './features/organization/workspace-model'
import type { Target, WorkspaceRequest } from './features/organization/workspace-model'
import './features/organization/organization.css'

const methods:Method[]=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']
const methodText=(m:Method)=>m==='DELETE'?'DEL':m
const requestSections=['Params','Headers','Body','Auth','Settings'] as const
type RequestSection=typeof requestSections[number]
interface TabView {requestSection:RequestSection;responseSection:string}
interface Execution { response?: RestResponse; error?: string; pending?: boolean }
type KeyValueUpdate = (previous: KeyValue[]) => KeyValue[]
const emptyDraft:WorkspaceRequest={id:'',collectionId:'',name:'Untitled request',method:'GET',url:'',body:'',query:[],headers:[],timeoutSeconds:15,language:'json'}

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
  const [envOpen,setEnvOpen]=useState(false)
  const [settings,setSettings]=useState(false)
  const organization=useWorkspace(demoMode)
  const data=organization.document
  const requests=data.requests
  const [tabs,setTabs]=useState<string[]>([])
  const [active,setActive]=useState('')
  const initialTabs=useRef(false)
  const [organizationAction,setOrganizationAction]=useState<OrganizationAction|null>(null)
  const [organizationError,setOrganizationError]=useState('')
  const [exchange,setExchange]=useState(false)
  const [historyRefresh,setHistoryRefresh]=useState(0)
  const [mcpSection,setMcpSection]=useState('Tools')
  const [mcpServer,setMcpServer]=useState('Endpoint Demo')
  const [split,setSplit]=useState(46)
  const [tabViews,setTabViews]=useState<Record<string,TabView>>({})
  const [executions,setExecutions]=useState<Record<string,Execution>>({})
  const [runner,setRunner]=useState<{draftId:string;request:RestRequest}|null>(null)
  const [renaming,setRenaming]=useState<string|null>(null)

  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('endpoint-theme',theme)},[theme])
  useEffect(()=>{
    const ac=new AbortController()
    const check=async()=>{setChecking(true);try{setHealth(await getHealth(ac.signal));setHealthError(false)}catch{if(!ac.signal.aborted){setHealth(null);setHealthError(true)}}finally{if(!ac.signal.aborted)setChecking(false)}}
    void check();const timer=setInterval(()=>void check(),15000)
    return()=>{ac.abort();clearInterval(timer)}
  },[])
  useEffect(()=>{
    if(!organization.loaded||organization.loading)return
    if(!initialTabs.current){
      initialTabs.current=true
      const ids=requests.slice(0,2).map(r=>r.id)
      setTabs(ids);setActive(ids[0]??'');return
    }
    const existing=new Set(requests.map(r=>r.id))
    setTabs(previous=>previous.every(id=>existing.has(id))?previous:previous.filter(id=>existing.has(id)))
    if(active&&!existing.has(active))setActive(tabs.find(id=>existing.has(id))??'')
  },[requests,organization.loaded,organization.loading,active,tabs])
  const draft=requests.find(r=>r.id===active)??emptyDraft
  const healthy=health?.status==='healthy'
  const canExecute=!demoMode&&healthy&&organization.loaded&&!organization.loading
  const selectedEnvironment=data.environments.find(e=>e.id===data.selectedEnvironmentId)??data.environments[0]
  const env=selectedEnvironment?.id??''
  const envName=selectedEnvironment?.name??'No environment'
  const query=draft.query
  const headers=draft.headers
  const execution=executions[draft.id]
  const view=tabViews[draft.id]??{requestSection:'Params',responseSection:'Pretty'}
  const requestSection=view.requestSection
  const responseSection=view.responseSection
  const updateView=(change:Partial<TabView>)=>setTabViews(previous=>({...previous,[draft.id]:{...(previous[draft.id]??{requestSection:'Params',responseSection:'Pretty'}),...change}}))
  const setRequestSection=(section:RequestSection)=>updateView({requestSection:section})
  const setResponseSection=(section:string)=>updateView({responseSection:section})
  function updateDraft(change:Partial<WorkspaceRequest>){organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,...change}:r)}))}
  const setQuery=(update:KeyValueUpdate)=>organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,query:update(r.query)}:r)}))
  const setHeaders=(update:KeyValueUpdate)=>organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,headers:update(r.headers)}:r)}))
  const setTimeoutSeconds=(timeout:number)=>updateDraft({timeoutSeconds:timeout})
  let environmentDiagnostic=''
  try{buildEnvironment(selectedEnvironment?.baseUrl??'',selectedEnvironment?.variables)}catch(cause){environmentDiagnostic=cause instanceof Error?cause.message:'Invalid environment variables.'}
  const setEnv=(id:string)=>organization.setDocument(old=>({...old,selectedEnvironmentId:id}))
  const updateEnvironment=(change:Partial<NonNullable<typeof selectedEnvironment>>)=>organization.setDocument(old=>({...old,environments:old.environments.map(e=>e.id===env?{...e,...change}:e)}))
  let resolvedUrl=''
  let requestDiagnostic=''
  function buildRestRequest():RestRequest {
    if(!Number.isInteger(draft.timeoutSeconds)||draft.timeoutSeconds<1||draft.timeoutSeconds>30)throw new Error('Timeout must be between 1 and 30 seconds.')
    const variables=buildEnvironment(selectedEnvironment?.baseUrl??'',selectedEnvironment?.variables)
    const resolve=(value:string)=>resolveTemplate(value,variables)
    const resolvedQuery=query.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const url=resolveRequestUrl(resolve(draft.url),'',resolvedQuery)
    const resolvedHeaders=headers.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const body=['GET','HEAD'].includes(draft.method)?null:draft.body?resolve(draft.body):null
    return {method:draft.method,url,headers:resolvedHeaders,body,timeoutSeconds:draft.timeoutSeconds}
  }
  try{if(draft.id)resolvedUrl=buildRestRequest().url}catch(cause){requestDiagnostic=cause instanceof Error?cause.message:'Invalid request.'}
  async function sendRequest(){
    if(!canExecute||execution?.pending||!draft.id)return
    const id=draft.id
    setExecutions(old=>({...old,[id]:{pending:true}}))
    try { const response=await executeRequest(buildRestRequest());setExecutions(old=>({...old,[id]:{response}}));setHistoryRefresh(n=>n+1) }
    catch(cause){setExecutions(old=>({...old,[id]:{error:cause instanceof Error?cause.message:'Request failed.'}}))}
  }
  function openRequestRunner(){
    try {setRunner({draftId:draft.id,request:buildRestRequest()})}
    catch(cause){setExecutions(old=>({...old,[draft.id]:{error:cause instanceof Error?cause.message:'Invalid request.'}}))}
  }
  const onRunnerResponse=useCallback((response:RestResponse)=>{
    if(runner){setExecutions(old=>({...old,[runner.draftId]:{response}}));setHistoryRefresh(n=>n+1)}
  },[runner])

  const status=checking?'Checking…':healthy?'Connected':healthError?'Backend offline':'Database unavailable'
  function chooseWorkspace(value:Workspace){setWorkspace(value);setSide(value==='rest'?'collections':'servers')}
  function openRequest(id:string){setWorkspace('rest');setActive(id);setTabs(old=>old.includes(id)?old:[...old,id]);setRenaming(null)}
  function closeTab(id:string){const remain=tabs.filter(t=>t!==id);setTabs(remain);if(active===id){setRenaming(null);setActive(remain[remain.length-1]??'')}}
  function newRequest(explicitTarget?:Target){
    const target=explicitTarget??(draft.collectionId?{collectionId:draft.collectionId,folderId:draft.folderId??null}:data.collections[0]?{collectionId:data.collections[0].id,folderId:null}:null)
    if(!target){setOrganizationAction({type:'collection'});return}
    if(data.requests.length>=200){setOrganizationError('Workspace limit: 200 requests.');return}
    const id=crypto.randomUUID()
    organization.setDocument(old=>({...old,requests:[...old.requests,{...emptyDraft,id,name:'Untitled request',...target}]}))
    openRequest(id);setRenaming(id)
  }
  function reloadWorkspace(){
    if(organization.dirty){setOrganizationAction({type:'reload'});return}
    initialTabs.current=false;void organization.reload()
  }
  function confirmOrganization(value?:string|Target){
    const action=organizationAction
    if(!action)return
    setOrganizationAction(null);setOrganizationError('')
    try{
      if(action.type==='signout'){void onExit?.();return}
      if(action.type==='reload'){initialTabs.current=false;setExecutions({});setTabViews({});setTabs([]);setActive('');void organization.reload();return}
      if(action.type==='collection'){
        if(data.collections.length>=20)throw new Error('Workspace limit: 20 collections.')
        if(data.collections.some(c=>c.name.trim().toLowerCase()===(value as string).toLowerCase()))throw new Error('Collection names must be unique.')
        organization.setDocument(old=>({...old,collections:[...old.collections,{id:crypto.randomUUID(),name:value as string}]}))
      }else if(action.type==='folder'){
        if(data.folders.length>=100)throw new Error('Workspace limit: 100 folders.')
        if(action.target.folderId&&folderPath(data,action.target.folderId).split(' / ').length>=8)throw new Error('Folders can be at most eight levels deep.')
        organization.setDocument(old=>({...old,folders:[...old.folders,{id:crypto.randomUUID(),collectionId:action.target.collectionId,parentFolderId:action.target.folderId??null,name:value as string}]}))
      }else if(action.type==='rename'){const renamed=renameItem(data,action.item,value as string);organization.setDocument(renamed)}
      else if(action.type==='delete')organization.setDocument(old=>deleteItem(old,action.item))
      else if(action.type==='move')organization.setDocument(old=>moveRequest(old,action.id,value as Target))
      else if(action.type==='environment'){
        if(data.environments.length>=30)throw new Error('Workspace limit: 30 environments.')
        if(data.environments.some(e=>e.name.trim().toLowerCase()===(value as string).toLowerCase()))throw new Error('Environment names must be unique.')
        const id=crypto.randomUUID();organization.setDocument(old=>({...old,environments:[...old.environments,{id,name:value as string,baseUrl:'',variables:[]}],selectedEnvironmentId:id}))
      }else if(action.type==='rename-environment'){if(data.environments.some(e=>e.id!==action.id&&e.name.trim().toLowerCase()===(value as string).toLowerCase()))throw new Error('Environment names must be unique.');organization.setDocument(old=>({...old,environments:old.environments.map(e=>e.id===action.id?{...e,name:value as string}:e)}))}
      else if(action.type==='delete-environment')organization.setDocument(old=>{const remaining=old.environments.filter(e=>e.id!==action.id);return {...old,environments:remaining,selectedEnvironmentId:old.selectedEnvironmentId===action.id?remaining[0]?.id??null:old.selectedEnvironmentId}})
    }catch(cause){setOrganizationError(cause instanceof Error?cause.message:'Workspace change failed.')}
  }
  function toggleTheme(){const next=theme==='dark'?'light':'dark';setTheme(next);if(!demoMode&&health?.status==='healthy')void saveTheme(next).catch(()=>{})}
  useEffect(()=>{
    function shortcuts(event:KeyboardEvent){
      if(event.isComposing||event.repeat||runner||settings||renaming||organizationAction||exchange)return
      if(workspace==='rest'&&tabs.length>0&&(event.ctrlKey||event.metaKey)&&event.key==='Enter'){
        event.preventDefault();event.stopPropagation()
        if(event.shiftKey)openRequestRunner()
        else void sendRequest()
      }
    }
    window.addEventListener('keydown',shortcuts,true)
    return()=>window.removeEventListener('keydown',shortcuts,true)
  })
  const activeCollection=data.collections.find(c=>c.id===draft.collectionId)
  const activeIcon=workspace==='rest'?<Globe2 size={17}/>:<Braces size={17}/>
  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Zap size={21} strokeWidth={2.5} fill="currentColor"/></div><span>endpoint<span className="brand-period">.</span></span><span className="version">PREVIEW</span></div>
      <div className="workspace-switch" aria-label="Workspace">
        <button className={workspace==='rest'?'selected':''} onClick={()=>chooseWorkspace('rest')}><Globe2 size={16}/>REST</button>
        <button className={workspace==='mcp'?'selected':''} onClick={()=>chooseWorkspace('mcp')}><Braces size={16}/>MCP</button>
      </div>
      <div className="top-right">
        {workspace==='rest'&&<div className="workspace-save-tools">
          <span title="Workspace saves are encrypted at rest; exports sanitize credentials." className={'save-state '+(organization.dirty?'dirty':organization.loaded?'saved':'')}><span className={'status-dot '+(organization.dirty?'amber':organization.loaded?'green':'muted')}/>{demoMode?'Demo only':organization.loading?'Loading…':organization.saving?'Saving…':organization.conflict?'Conflict':organization.dirty?'Unsaved':organization.loaded?'Saved':'Not loaded'}</span>
          <button className="small-button" title="Save workspace (encrypted local storage)" disabled={demoMode||!healthy||organization.loading||organization.saving||!organization.dirty||organization.conflict} onClick={()=>void organization.save()}><Save size={13}/> Save</button>
          <button className="small-button" title="Import or export workspace" disabled={demoMode||!organization.loaded||organization.loading} onClick={()=>setExchange(true)}>Import / export</button>
          <button className="small-button" title="Reload from server" disabled={demoMode||organization.loading||organization.saving} onClick={reloadWorkspace}>Reload</button>
        </div>}
        <div className="status-pulse" title={health?.checkedAt??'Live API health'}><span className={'status-dot '+(healthy?'green':checking?'amber':'muted')}></span><span>{status}</span></div>
        <div className="separator"/>
        <button className="icon-button" title="Toggle theme" aria-label="Toggle theme" onClick={toggleTheme}>{theme==='dark'?<Sun size={17}/>:<Moon size={17}/>}</button>
        <button className="icon-button" title="Settings" aria-label="Settings" onClick={()=>setSettings(true)}><Settings2 size={17}/></button>
        {demoMode ? <span className="demo-label" title="Example-only preview; not authenticated">UI DEMO</span> : <div className="avatar" title={accountName ?? 'Local owner'}>{(accountName ?? 'EP').slice(0,2).toUpperCase()}</div>}
        {onExit && <button className="icon-button exit-button" aria-label={demoMode?'Exit preview':'Sign out'} title={demoMode?'Exit preview':'Sign out'} disabled={exitPending} onClick={()=>{if(organization.dirty&&!demoMode)setOrganizationAction({type:'signout'});else void onExit()}}><LogOut size={17}/></button>}
      </div>
    </header>

    {demoMode&&<div className="demo-banner"><CircleHelp size={15}/> Example-only UI preview · not signed in · nothing is saved to the server.</div>}
    {exitError&&<div className="demo-banner" role="alert">{exitError}</div>}
    {(organization.error||organizationError)&&<div className="workspace-state-banner" role="alert">{organization.error||organizationError}{organization.conflict&&<button className="small-button" onClick={reloadWorkspace}>Reload server version</button>}</div>}
    <div className="workbench">
      <nav className="rail" aria-label="Secondary navigation">
        {(workspace==='rest'?[['collections',Layers3,'Collections'],['environments',ListTree,'Environments'],['history',History,'History']]:[['servers',Database,'Servers'],['history',History,'History']]).map(([id,Icon,label])=>{const I=Icon as typeof Layers3;return <button key={id as string} className={side===id?'active':''} title={label as string} aria-label={label as string} onClick={()=>{setSide(id as string);setSidebar(true)}}><I size={21} strokeWidth={1.7}/></button>})}
        <div className="rail-bottom"><button title="About Endpoint" aria-label="About Endpoint" onClick={()=>setSettings(true)}><CircleHelp size={20}/></button><button title={sidebar?'Collapse sidebar':'Expand sidebar'} aria-label={sidebar?'Collapse sidebar':'Expand sidebar'} onClick={()=>setSidebar(!sidebar)}>{sidebar?<PanelLeftClose size={20}/>:<PanelLeftOpen size={20}/>}</button></div>
      </nav>
      {sidebar&&<aside className="sidebar">
        <div className="sidebar-title"><span>{side==='collections'?'COLLECTIONS':side==='environments'?'ENVIRONMENTS':side==='servers'?'MCP SERVERS':'HISTORY'}</span>{side==='collections'&&<button className="icon-button" title="New collection" aria-label="New collection" disabled={!organization.loaded||organization.loading} onClick={()=>setOrganizationAction({type:'collection'})}><Plus size={16}/></button>}</div>
        {side==='collections'&&(organization.loaded&&!organization.loading?<WorkspaceTree document={data} activeId={active} onOpen={openRequest} onNewCollection={()=>setOrganizationAction({type:'collection'})} onNewFolder={target=>setOrganizationAction({type:'folder',target})} onNewRequest={newRequest} onRename={item=>setOrganizationAction({type:'rename',item})} onDelete={item=>setOrganizationAction({type:'delete',item})} onMove={id=>setOrganizationAction({type:'move',id})}/>:<div className="empty-sidebar"><Layers3 size={28}/><b>{organization.loading?'Loading workspace…':'Workspace unavailable'}</b><p>Use Reload to retrieve the saved workspace.</p></div>)}
        {side==='environments'&&<div className="side-content">
          {data.environments.map(environment=><button className={'environment-row '+(env===environment.id?'active':'')} key={environment.id} onClick={()=>setEnv(environment.id)}><span className={'status-dot '+(env===environment.id?'green':'violet')}/><div><b>{environment.name}</b><small>{environment.baseUrl||'No base URL'}</small></div>{env===environment.id&&<Check size={15}/>}</button>)}
          {organization.loaded&&!organization.loading&&<div className="environment-actions"><button className="small-button" disabled={data.environments.length>=30} onClick={()=>setOrganizationAction({type:'environment'})}><Plus size={12}/> New</button>{selectedEnvironment&&<><button className="small-button" onClick={()=>setOrganizationAction({type:'rename-environment',id:env})}>Rename</button><button className="small-button danger-text" onClick={()=>setOrganizationAction({type:'delete-environment',id:env})}>Delete</button></>}</div>}
          {selectedEnvironment?<EnvironmentEditor name={envName} baseUrl={selectedEnvironment.baseUrl} rows={selectedEnvironment.variables} diagnostic={environmentDiagnostic} onBaseUrl={baseUrl=>updateEnvironment({baseUrl})} onRows={variables=>updateEnvironment({variables})}/>:<p className="empty-environment">No environment selected. Absolute URLs can still be used.</p>}
        </div>}
        {side==='history'&&<HistoryPanel demoMode={demoMode} refreshKey={historyRefresh}/>}
        {side==='servers'&&<div className="server-list">
          {['Endpoint Demo','Local MCP Server'].map((server,i)=><button key={server} className={'server-row '+(mcpServer===server?'active':'')} onClick={()=>{setMcpServer(server);setMcpSection('Tools')}}><div className="server-icon"><Braces size={17}/></div><div><b>{server}</b><small>{i===0?'Sample configuration':'Local draft'}</small></div><span className="status-dot muted"/></button>)}
          <div className="sidebar-note"><span className="tiny-dot"/> MCP PREVIEW <p>Streamable HTTP and server discovery will use the official C# SDK in a later milestone.</p></div>
        </div>}
        <div className="sidebar-foot"><div className="workspace-indicator"><span className="workspace-cube"><Layers3 size={15}/></span><div><b>My Workspace</b><small>{demoMode?"Demo • Unsaved":"Local • Single owner"}</small></div></div></div>
      </aside>}

      <main className="main-area">
        <div className="breadcrumb"><span>{activeIcon}</span><span>{workspace==='rest'?'REST workspace':'MCP workspace'}</span><ChevronRight size={13}/><b>{workspace==='rest'?(activeCollection?.name??'My Workspace'):mcpServer}</b><span className="breadcrumb-right"><div className="env-selector"><button className="environment-button" onClick={()=>setEnvOpen(!envOpen)} aria-expanded={envOpen}><span className="status-dot green"/>{envName}<ChevronDown size={14}/></button>{envOpen&&<div className="dropdown" role="menu">{data.environments.map(e=><button key={e.id} role="menuitem" onClick={()=>{setEnv(e.id);setEnvOpen(false)}}>{e.name}{e.id===env&&<Check size={14}/>}</button>)}</div>}</div></span></div>
        {workspace==='rest'?<>
          <div className="request-tabs">{tabs.map(id=>{const r=requests.find(item=>item.id===id);if(!r)return null;return <div key={id} className={'request-tab '+(id===active?'active':'')}><button className="tab-title" title={r.name+" · double-click to rename"} onClick={()=>openRequest(id)} onDoubleClick={()=>{openRequest(id);setRenaming(id)}}><span className={'method method-'+r.method}>{methodText(r.method)}</span><span>{r.name}</span></button><button className="tab-close" aria-label={'Close '+r.name} onClick={()=>closeTab(id)}><X size={13}/></button></div>})}<button className="add-tab" aria-label="New request tab" title="New request tab" disabled={!organization.loaded||organization.loading} onClick={()=>newRequest()}><Plus size={17}/></button></div>
          {!draft.id||tabs.length===0||organization.loading?<div className="main-empty"><Globe2 size={36}/><h2>{organization.loading?"Loading workspace…":"No request open"}</h2><p>Open a request from your collection or create a draft.</p><button className="primary" disabled={!organization.loaded||organization.loading} onClick={()=>newRequest()}><Plus size={15}/>New request</button></div>:<>
            <div className="request-header"><div className="request-eyebrow"><RequestName key={draft.id} name={draft.name} editing={renaming===draft.id} onEdit={()=>setRenaming(draft.id)} onSave={name=>{updateDraft({name});setRenaming(null)}} onCancel={()=>setRenaming(null)}/><span className="draft-badge">{demoMode?"DEMO DRAFT":organization.dirty?"UNSAVED":"SAVED"}</span></div><div className="address-row">
                <select aria-label="HTTP method" value={draft.method} className={'method-select method-'+draft.method} onChange={e=>updateDraft({method:e.target.value as Method})}>{methods.map(m=><option key={m}>{m}</option>)}</select>
                <input aria-label="Request URL" maxLength={4096} placeholder="Enter an HTTP request URL" value={draft.url} onChange={e=>updateDraft({url:e.target.value})}/>
              <button className="send-button" disabled={!canExecute||execution?.pending} title={demoMode?'Sign in to execute HTTP requests':!canExecute?'Backend unavailable':'Execute HTTP request (Ctrl/Cmd+Enter)'} onClick={()=>void sendRequest()}>{execution?.pending?'Sending…':'Send'} <ArrowRight size={16}/></button></div>
              <div className="resolved-url"><Globe2 size={13}/><span title={requestDiagnostic||resolvedUrl} className={requestDiagnostic?'url-diagnostic':''}>{requestDiagnostic||resolvedUrl||'Enter a request URL'}</span><button className="small-button runner-open" title="Open runner (Ctrl/Cmd+Shift+Enter)" onClick={openRequestRunner} disabled={execution?.pending||!organization.loaded||organization.loading}><Play size={12}/> Runner</button><span className="milestone">{demoMode?'UI demo · execution disabled':canExecute?'REST execution ready':'Backend unavailable'}</span></div>
            </div>
            <div className="editor-split" style={{gridTemplateColumns:`minmax(280px,${split}fr) 7px minmax(300px,${100-split}fr)`}}>
              <section className="editor-pane request-pane">
                <div className="pane-heading"><div><span className="pane-icon"><Code2 size={16}/></span><h2>Request</h2></div><span className="pane-label">CONFIGURATION</span></div>
                <nav className="section-tabs" aria-label="Request configuration">{requestSections.map(s=><button key={s} className={requestSection===s?'active':''} onClick={()=>setRequestSection(s)}>{s}{s==='Params'&&<small>{query.filter(q=>q.enabled).length}</small>}</button>)}</nav>
                {requestSection==='Params'&&<div className="pane-content"><div className="subheading"><b>Query parameters</b><button className="small-button" disabled={query.length>=50} onClick={()=>setQuery(q=>[...q,{key:'',value:'',enabled:true}])}><Plus size={13}/> Add</button></div><div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{query.map((q,i)=><div className="kv-grid" key={i}><input aria-label={'Enable parameter '+(i+1)} type="checkbox" checked={q.enabled} onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,enabled:e.target.checked}:p))}/><input aria-label={'Parameter key '+(i+1)} value={q.key} placeholder="Key" maxLength={128} onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,key:e.target.value}:p))}/><input aria-label={'Parameter value '+(i+1)} value={q.value} placeholder="Value" maxLength={4096} onChange={e=>setQuery(prev=>prev.map((p,j)=>j===i?{...p,value:e.target.value}:p))}/><button className="icon-button" aria-label={'Remove parameter '+(i+1)} onClick={()=>setQuery(p=>p.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}</div><p className="help-text">Enabled query parameters are appended to the resolved URL.</p></div>}
                {requestSection==='Headers'&&<div className="pane-content"><div className="subheading"><b>Request headers</b><button className="small-button" disabled={headers.length>=50} onClick={()=>setHeaders(q=>[...q,{key:'',value:'',enabled:true}])}><Plus size={13}/> Add</button></div><div className="kv-table"><div className="kv-grid kv-head"><span/><span>KEY</span><span>VALUE</span><span/></div>{headers.map((q,i)=><div className="kv-grid" key={i}><input aria-label={'Enable header '+(i+1)} type="checkbox" checked={q.enabled} onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,enabled:e.target.checked}:p))}/><input aria-label={'Header key '+(i+1)} value={q.key} placeholder="Key" maxLength={128} onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,key:e.target.value}:p))}/><input aria-label={'Header value '+(i+1)} value={q.value} placeholder="Value" maxLength={4096} onChange={e=>setHeaders(prev=>prev.map((p,j)=>j===i?{...p,value:e.target.value}:p))}/><button className="icon-button" aria-label={'Remove header '+(i+1)} onClick={()=>setHeaders(p=>p.filter((_,j)=>j!==i))}><X size={14}/></button></div>)}</div><p className="help-text">Enabled headers are included when you Send. Save persists enabled and disabled header drafts locally; exports sanitize credentials.</p></div>}
                {requestSection==='Body'&&<div className="pane-content body-editor-content"><div className="subheading"><b>Request body</b><label className="body-language">Syntax <select aria-label="Request body language" value={draft.language} onChange={e=>updateDraft({language:e.target.value as EditorLanguage})}><option value="json">JSON</option><option value="plaintext">Text</option><option value="xml">XML</option><option value="html">HTML</option></select></label></div>
                <LazyEditor key={draft.id} label="Request body" value={draft.body??''} theme={theme} language={draft.language} onChange={body=>updateDraft({body})}/>
                <p className="help-text">Diagnostics are advisory. Send intentionally invalid JSON if needed. GET and HEAD requests do not include a body. Ctrl/Cmd+Enter sends; Ctrl/Cmd+Shift+Enter opens the runner.</p></div>}

                {requestSection==='Auth'&&<div className="pane-content"><div className="feature-empty"><Unplug size={26}/><h3>Authentication is planned</h3><p>Dedicated credential management is planned. Configure explicit request headers only if you trust the destination. Never enter secrets in the UI demo.</p></div></div>}
                {requestSection==='Settings'&&<div className="pane-content"><div className="subheading"><b>Execution settings</b></div><label className="timeout-setting">Request timeout (seconds)<input type="number" min={1} max={30} value={Number.isNaN(draft.timeoutSeconds)?'':draft.timeoutSeconds} onChange={e=>setTimeoutSeconds(e.target.valueAsNumber)}/></label><p className="help-text">Timeout is enforced by the local server. Redirects and destinations are subject to server security policy.</p></div>}
                <div className="pane-foot"><span><span className="status-dot muted"/> {demoMode?"Demo · not persisted":organization.dirty?"Unsaved changes":"Saved locally"}</span><span>{execution?.pending?"Sending…":execution?.response?"Response received":"Not executed"}</span></div>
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
    <footer className="statusbar"><div><span className="footer-app"><Zap size={12}/> Endpoint v0.4.0</span><span className="footer-divider"/><span><Database size={13}/> PostgreSQL: {healthy?'connected':health?'unavailable':'not connected'}</span></div><div><span>Milestone 4 • Organization</span><span className="footer-divider"/><span>{demoMode?"Preview · not authenticated":"Local developer workspace"}</span></div></footer>
    {organizationAction&&<OrganizationDialog action={organizationAction} document={data} onCancel={()=>setOrganizationAction(null)} onConfirm={confirmOrganization}/>}
    {exchange&&<ExchangeDialog document={data} demoMode={demoMode} onClose={()=>setExchange(false)} onImport={value=>organization.setDocument(value)}/>}
    {runner&&<RequestRunner request={runner.request} enabled={canExecute} onClose={()=>setRunner(null)} onResponse={onRunnerResponse}/>}
    {settings&&<div className="modal-overlay" onClick={()=>setSettings(false)}><section className="settings-modal" role="dialog" aria-modal="true" aria-label="Workspace settings" onClick={e=>e.stopPropagation()}><div className="modal-header"><h2>Workspace settings</h2><button className="icon-button" title="Close settings" aria-label="Close settings" onClick={()=>setSettings(false)}><X size={19}/></button></div><div className="setting-row"><div><b>Appearance</b><p>Switch the workspace color theme.</p></div><button className="small-button" onClick={toggleTheme}>{theme==='dark'?<Sun size={16}/>:<Moon size={16}/>} {theme==='dark'?'Light':'Dark'} mode</button></div><div className="setting-row"><div><b>Backend</b><p>{health?.service??'Not connected'} • {health?.version??'frontend preview'}</p></div><span className="pill">{status}</span></div><div className="setting-row"><div><b>Database</b><p>PostgreSQL via EF Core</p></div><span className="pill">{health?.database??'not connected'}</span></div><div className="settings-info"><h3>REST editor and shortcuts</h3><p>Endpoint is a trusted single-owner local app. Signed-in owners can execute HTTP requests and run a bounded sequence. Use Ctrl/Cmd+Enter to send and Ctrl/Cmd+Shift+Enter to open the runner. Workspace Save persists encrypted local drafts and environments. Exports redact credentials. MCP execution remains planned.</p></div><button className="primary" onClick={()=>setSettings(false)}>Done</button></section></div>}
  </div>
}
export default App
