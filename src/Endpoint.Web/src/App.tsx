import { useActiveWorkspaceId } from './features/organization/account-workspaces'
import { AccountWorkspaceHost, AccountWorkspacePicker } from './features/organization/AccountWorkspacePicker'
import type { WorkspaceSelection } from './features/organization/AccountWorkspacePicker'
import { version } from './services/version'
import { useCallback,useEffect,useRef,useState } from 'react'
import { ArrowRight, Check, ChevronDown, ChevronRight, CircleHelp, Code2, Database, Globe2, History, Layers3, ListTree, LogOut, Moon, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Columns2, Plus, Play, Save, Settings2, Sun, X, Zap } from 'lucide-react'
import type { Health, Method } from './types/workspace'
import { getHealth } from './services/api'
import { ResponseViewer } from './features/rest/ResponseViewer'
import { RequestRunner } from './features/rest/RequestRunner'
import { LazyEditor } from './features/rest/LazyEditor'
import type { EditorLanguage } from './features/rest/MonacoTextEditor'
import { EnvironmentEditor } from './features/rest/EnvironmentEditor'
import { RequestName } from './features/rest/RequestName'
import { AuthEditor } from './features/rest/AuthEditor'
import { applyRequestAuth } from './features/rest/request-auth'
import { KeyValueEditor } from './features/rest/KeyValueEditor'
import { RequestCode } from './features/rest/RequestCode'
import { evaluateAssertions } from './features/rest/assertions'
import type { RequestAssertion, AssertionResult } from './features/rest/assertions'
import { AssertionEditor } from './features/rest/AssertionEditor'
import { CollectionRunner } from './features/rest/CollectionRunner'
import type { CollectionRunItem, CollectionRunResult } from './features/rest/collection-run'
import { buildEnvironment, environmentRows, resolveTemplate } from './features/rest/templates'
import { executeRequest, resolveRequestUrl } from './features/rest/rest-api'
import type { KeyValue, RestRequest, RestResponse } from './features/rest/rest-api'
import './features/rest/rest.css'
import { GraphQlEditor } from './features/graphql/GraphQlEditor'
import { graphQlPayload, graphQlRequest, readGraphQlDraft } from './features/graphql/graphql-request'
import { changeProtocol, newProtocolDraft, protocolOf } from './features/graphql/request-protocol'
import type { RequestProtocol } from './features/graphql/request-protocol'
import { RequestProtocolDialog } from './features/graphql/RequestProtocolDialog'
import { useWorkspace } from './features/organization/useWorkspace'
import { WorkspaceTree } from './features/organization/WorkspaceTree'
import { OrganizationDialog } from './features/organization/OrganizationDialog'
import type { OrganizationAction } from './features/organization/OrganizationDialog'
import { ExchangeDialog } from './features/organization/ExchangeDialog'
import { HistoryPanel } from './features/organization/HistoryPanel'
import { deleteItem, folderPath, moveRequest, renameItem } from './features/organization/workspace-model'
import type { Target, WorkspaceRequest } from './features/organization/workspace-model'
import './features/organization/organization.css'
import { DocumentationButton } from './features/docs/DocumentationButton'
import { AccountMenu } from './features/auth/AccountMenu'
import { SettingsDialog } from './features/settings/SettingsDialog'
import { useAppPreferences } from './features/settings/preferences'

const methods:Method[]=['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']
const methodText=(m:Method)=>m==='DELETE'?'DEL':m
const requestSections=['Params','Headers','Body','Auth','Tests','Docs','Code','Settings'] as const
type RequestSection=typeof requestSections[number]
interface TabView {requestSection:RequestSection;responseSection:string}
interface Execution { response?: RestResponse; error?: string; pending?: boolean; cancelled?:boolean; testResults?:AssertionResult[] }
type KeyValueUpdate = (previous: KeyValue[]) => KeyValue[]
const emptyDraft:WorkspaceRequest={id:'',collectionId:'',name:'Untitled request',method:'GET',url:'',body:'',query:[],headers:[],timeoutSeconds:15,language:'json'}

interface AppProps {
  accountName?: string
  demoMode?: boolean
  publicDemo?: boolean
  onExit?: () => void | Promise<void>
  exitPending?: boolean
  exitError?: string
}
function WorkspaceApp({ selection, accountName, demoMode = false, publicDemo = false, onExit, exitPending = false, exitError }: AppProps & { selection?:WorkspaceSelection }) {
  const workspaceId=useActiveWorkspaceId()
  const preferences=useAppPreferences(demoMode)
  const {theme,layout,defaultTimeoutSeconds}=preferences.value
  const [health,setHealth]=useState<Health|null>(null)
  const [healthError,setHealthError]=useState(false)
  const [checking,setChecking]=useState(true)
  const [side,setSide]=useState('collections')
  const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width: 900px)').matches)
  const [sidebar,setSidebar]=useState(()=>!window.matchMedia('(max-width: 900px)').matches)
  const [protocolChooser,setProtocolChooser]=useState<{target?:Target}|null>(null)
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 900px)')
    const change=()=>{setMobile(media.matches);setSidebar(!media.matches)}
    media.addEventListener('change',change)
    return()=>media.removeEventListener('change',change)
  },[])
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
  const [split,setSplit]=useState(46)
  const [tabViews,setTabViews]=useState<Record<string,TabView>>({})
  const [executions,setExecutions]=useState<Record<string,Execution>>({})
  const [runner,setRunner]=useState<{draftId:string;request:RestRequest;displayUrl:string;assertions:RequestAssertion[]}|null>(null)
  const controllers=useRef(new Map<string,AbortController>())
  useEffect(()=>()=>{for(const controller of controllers.current.values())controller.abort()},[])
  const [collectionRun,setCollectionRun]=useState<{name:string;items:CollectionRunItem[]}|null>(null)
  const [renaming,setRenaming]=useState<string|null>(null)

  useEffect(()=>{document.documentElement.dataset.theme=theme},[theme])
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
  const selectedEnvironment=data.environments.find(e=>e.id===data.selectedEnvironmentId)
  const env=selectedEnvironment?.id??''
  const envName=selectedEnvironment?.name??'No environment'
  const query=draft.query
  const headers=draft.headers
  const execution=executions[draft.id]
  const defaultView:TabView={requestSection:draft.language==='graphql'?'Body':'Params',responseSection:'Pretty'}
  const view=tabViews[draft.id]??defaultView
  const requestSection=view.requestSection
  const responseSection=view.responseSection
  const updateView=(change:Partial<TabView>)=>setTabViews(previous=>({...previous,[draft.id]:{...(previous[draft.id]??defaultView),...change}}))
  const setRequestSection=(section:RequestSection)=>updateView({requestSection:section})
  const setResponseSection=(section:string)=>updateView({responseSection:section})
  function updateDraft(change:Partial<WorkspaceRequest>){organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,...change}:r)}))}
  const setQuery=(update:KeyValueUpdate)=>organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,query:update(r.query)}:r)}))
  const setHeaders=(update:KeyValueUpdate)=>organization.setDocument(old=>({...old,requests:old.requests.map(r=>r.id===draft.id?{...r,headers:update(r.headers)}:r)}))
  const setTimeoutSeconds=(timeout:number)=>updateDraft({timeoutSeconds:timeout})
  let environmentDiagnostic=''
  try{buildEnvironment(environmentRows(selectedEnvironment?.baseUrl,selectedEnvironment?.variables))}catch(cause){environmentDiagnostic=cause instanceof Error?cause.message:'Invalid environment variables.'}
  const setEnv=(id:string)=>organization.setDocument(old=>({...old,selectedEnvironmentId:id||null}))
  const updateEnvironment=(change:Partial<NonNullable<typeof selectedEnvironment>>)=>organization.setDocument(old=>({...old,environments:old.environments.map(e=>e.id===env?{...e,...change}:e)}))
  let resolvedUrl=''
  let requestDiagnostic=''
  function buildRestRequest(preview=false,requestDraft:WorkspaceRequest=draft,introspection=false):RestRequest {
    if(!Number.isInteger(requestDraft.timeoutSeconds)||requestDraft.timeoutSeconds<1||requestDraft.timeoutSeconds>30)throw new Error('Timeout must be between 1 and 30 seconds.')
    const variables=buildEnvironment(environmentRows(selectedEnvironment?.baseUrl,selectedEnvironment?.variables))
    const resolve=(value:string)=>resolveTemplate(value,variables)
    const resolvedQuery=requestDraft.query.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const resolvedHeaders=requestDraft.headers.filter(item=>item.enabled&&item.key.trim()).map(item=>({...item,key:resolve(item.key),value:resolve(item.value)}))
    const auth=applyRequestAuth(requestDraft.auth,resolvedHeaders,resolvedQuery,resolve,publicDemo)
    // Preview the URI without adding an authorization query value to the UI.
    const url=resolveRequestUrl(resolve(requestDraft.url),preview?resolvedQuery:auth.query)
    if(requestDraft.language==='graphql'){
      const request:RestRequest={method:'POST',url,headers:auth.headers,body:null,timeoutSeconds:requestDraft.timeoutSeconds}
      if(preview)return request
      return graphQlRequest(request,graphQlPayload(readGraphQlDraft(requestDraft.body),resolve,introspection,publicDemo))
    }
    const body=['GET','HEAD'].includes(requestDraft.method)?null:requestDraft.body?resolve(requestDraft.body):null
    const contentTypes={json:'application/json',plaintext:'text/plain',xml:'application/xml',html:'text/html'}
    if(body!==null&&!auth.headers.some(h=>h.key.toLowerCase()==='content-type')){
      auth.headers=[...auth.headers,{key:'Content-Type',value:contentTypes[requestDraft.language],enabled:true}]
    }
    return {method:requestDraft.method,url,headers:auth.headers,body,timeoutSeconds:requestDraft.timeoutSeconds}
  }
  let codeRequest:RestRequest|undefined
  try{if(draft.id){resolvedUrl=buildRestRequest(true).url;codeRequest=buildRestRequest()}}catch(cause){requestDiagnostic=cause instanceof Error?cause.message:'Invalid request.'}
  async function sendRequest(introspection=false){
    if(!canExecute||controllers.current.has(draft.id)||!draft.id)return
    const id=draft.id
    const controller=new AbortController()
    controllers.current.set(id,controller)
    setExecutions(old=>({...old,[id]:{pending:true}}))
    try { const response=await executeRequest(buildRestRequest(false,draft,introspection),workspaceId,controller.signal);if(!controller.signal.aborted){setExecutions(old=>({...old,[id]:{response,testResults:introspection?undefined:evaluateAssertions(draft.assertions??[],response)}}));setHistoryRefresh(n=>n+1)} }
    catch(cause){setExecutions(old=>({...old,[id]:controller.signal.aborted?{cancelled:true}:{error:cause instanceof Error?cause.message:'Request failed.'}}))}
    finally{controllers.current.delete(id);if(controller.signal.aborted)setExecutions(old=>({...old,[id]:{cancelled:true}}))}

  }
  function openCollectionRunner(collectionId:string){
    if(Object.values(executions).some(result=>result.pending)||runner)return
    const collection=data.collections.find(c=>c.id===collectionId)
    if(!collection)return
    const items=data.requests.filter(r=>r.collectionId===collectionId).map(r=>{
      const info={id:r.id,name:r.name,method:r.method,assertions:r.assertions??[]}
      try{if(publicDemo&&r.language==='graphql')throw new Error('Public GraphQL demo permits single requests only.');return {...info,request:buildRestRequest(false,r)}}
      catch(cause){return {...info,error:cause instanceof Error?cause.message:'Invalid request.'}}
    })
    setCollectionRun({name:collection.name,items})
  }
  function onCollectionResult(result:CollectionRunResult){
    setExecutions(old=>({...old,[result.item.id]:{response:result.response,error:result.error,testResults:result.tests}}))
    setHistoryRefresh(n=>n+1)
  }
  function openRequestRunner(){
    if(publicDemo&&draft.language==='graphql')return
    try {setRunner({draftId:draft.id,request:buildRestRequest(),displayUrl:buildRestRequest(true).url,assertions:draft.assertions??[]})}
    catch(cause){setExecutions(old=>({...old,[draft.id]:{error:cause instanceof Error?cause.message:'Invalid request.'}}))}
  }
  const onRunnerResponse=useCallback((response:RestResponse)=>{
    if(runner){setExecutions(old=>({...old,[runner.draftId]:{response,testResults:evaluateAssertions(runner.assertions,response)}}));setHistoryRefresh(n=>n+1)}
  },[runner])

  const status=checking?'Checking…':healthy?'Connected':healthError?'Backend offline':'Database unavailable'
  function openRequest(id:string){setActive(id);setTabs(old=>old.includes(id)?old:[...old,id]);setRenaming(null);if(mobile)setSidebar(false)}
  function closeTab(id:string){const remain=tabs.filter(t=>t!==id);setTabs(remain);if(active===id){setRenaming(null);setActive(remain[remain.length-1]??'')}}
  function newRequest(explicitTarget?:Target){setProtocolChooser({target:explicitTarget})}
  function createRequest(protocol:RequestProtocol,explicitTarget?:Target){
    if(preferences.loading){setOrganizationError("Wait for your app preferences to load before creating a request.");return}
    const target=explicitTarget??(draft.collectionId?{collectionId:draft.collectionId,folderId:draft.folderId??null}:data.collections[0]?{collectionId:data.collections[0].id,folderId:null}:null)
    if(!target){setOrganizationAction({type:'collection',requestProtocol:protocol});return}
    if(data.requests.length>=200){setOrganizationError('Workspace limit: 200 requests.');return}
    const id=crypto.randomUUID()
    organization.setDocument(old=>({...old,requests:[...old.requests,{...emptyDraft,...newProtocolDraft(protocol),id,name:'Untitled request',timeoutSeconds:defaultTimeoutSeconds,...target}]}))
    openRequest(id);if(!mobile)setRenaming(id)
  }
  function switchProtocol(protocol:RequestProtocol){
    if(protocolOf(draft)===protocol)return
    const change=changeProtocol(draft,protocol)
    if(change.requiresConfirmation&&!window.confirm('Replace the existing REST body with an empty GraphQL operation?'))return
    updateDraft(change.patch)
    setRequestSection('Body')
  }
  function duplicateRequest(id:string){
    const source=requests.find(r=>r.id===id)
    if(!source)return
    if(requests.length>=200){setOrganizationError('Workspace limit: 200 requests.');return}
    const duplicateId=crypto.randomUUID()
    organization.setDocument(old=>({...old,requests:[...old.requests,{...source,id:duplicateId,name:source.name.slice(0,93)+' (copy)'}]}))
    openRequest(duplicateId)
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
        const collectionId=crypto.randomUUID()
        if(action.requestProtocol){
          if(data.requests.length>=200)throw new Error('Workspace limit: 200 requests.')
          const id=crypto.randomUUID()
          organization.setDocument(old=>({...old,collections:[...old.collections,{id:collectionId,name:value as string}],requests:[...old.requests,{...emptyDraft,...newProtocolDraft(action.requestProtocol!),id,collectionId,folderId:null,timeoutSeconds:defaultTimeoutSeconds}]}))
          openRequest(id);if(!mobile)setRenaming(id)
        }else organization.setDocument(old=>({...old,collections:[...old.collections,{id:collectionId,name:value as string}]}))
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
        const id=crypto.randomUUID();organization.setDocument(old=>({...old,environments:[...old.environments,{id,name:value as string,variables:[]}],selectedEnvironmentId:id}))
      }else if(action.type==='rename-environment'){if(data.environments.some(e=>e.id!==action.id&&e.name.trim().toLowerCase()===(value as string).toLowerCase()))throw new Error('Environment names must be unique.');organization.setDocument(old=>({...old,environments:old.environments.map(e=>e.id===action.id?{...e,name:value as string}:e)}))}
      else if(action.type==='delete-environment')organization.setDocument(old=>{const remaining=old.environments.filter(e=>e.id!==action.id);return {...old,environments:remaining,selectedEnvironmentId:old.selectedEnvironmentId===action.id?remaining[0]?.id??null:old.selectedEnvironmentId}})
    }catch(cause){setOrganizationError(cause instanceof Error?cause.message:'Workspace change failed.')}
  }
  function toggleTheme(){void preferences.save({...preferences.value,theme:theme==='dark'?'light':'dark'}).then(ok=>{if(!ok)setSettings(true)})}
  useEffect(()=>{
    function shortcuts(event:KeyboardEvent){
      if(event.isComposing||event.repeat||runner||collectionRun||settings||renaming||organizationAction||protocolChooser||exchange||document.querySelector('.docs-dialog[open], .account-workspace-picker [role=dialog]'))return
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
        event.preventDefault();event.stopPropagation()
        if(!demoMode&&healthy&&organization.dirty&&!organization.loading&&!organization.saving&&!organization.conflict)void organization.save()
        return
      }
      if(tabs.length>0&&(event.ctrlKey||event.metaKey)&&event.key==='Enter'){
        event.preventDefault();event.stopPropagation()
        if(event.shiftKey)openRequestRunner()
        else void sendRequest()
      }
    }
    window.addEventListener('keydown',shortcuts,true)
    return()=>window.removeEventListener('keydown',shortcuts,true)
  })
  function canLeaveWorkspace(){
    if(preferences.saving||organization.saving||runner||collectionRun||exchange||Object.values(executions).some(result=>result.pending)){
      setOrganizationError('Finish the current save, request, or runner before switching workspaces.')
      return false
    }
    return !organization.dirty || window.confirm('Discard unsaved request edits and leave this workspace?')
  }
  const activeCollection=data.collections.find(c=>c.id===draft.collectionId)
  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Zap size={21} strokeWidth={2.5} fill="currentColor"/></div><span>endpoint<span className="brand-period">.</span></span><span className="version">PREVIEW</span></div>
      {selection&&<AccountWorkspacePicker selection={selection} canLeave={canLeaveWorkspace}/>}
      <div className="top-right">
        <div className="workspace-save-tools">
          <span title="Workspace saves are encrypted at rest; exports sanitize credentials." className={'save-state '+(organization.dirty?'dirty':organization.loaded?'saved':'')}><span className={'status-dot '+(organization.dirty?'amber':organization.loaded?'green':'muted')}/>{demoMode?'Demo only':organization.loading?'Loading…':organization.saving?'Saving…':organization.conflict?'Conflict':organization.dirty?'Unsaved':organization.loaded?'Saved':'Not loaded'}</span>
          <button className="small-button" title="Save workspace (encrypted local storage)" disabled={demoMode||!healthy||organization.loading||organization.saving||!organization.dirty||organization.conflict} onClick={()=>void organization.save()}><Save size={13}/> Save</button>
          <button className="small-button" title="Import or export workspace" disabled={demoMode||!organization.loaded||organization.loading} onClick={()=>setExchange(true)}>Import / export</button>
          <button className="small-button" title="Reload from server" disabled={demoMode||organization.loading||organization.saving} onClick={reloadWorkspace}>Reload</button>
        </div>
        <div className="top-actions"><div className="status-pulse" title={health?.checkedAt??'Live API health'}><span className={'status-dot '+(healthy?'green':checking?'amber':'muted')}></span><span>{status}</span></div>
        <div className="separator"/>
        <DocumentationButton publicDemo={publicDemo} />
        <button className="icon-button" title="Toggle theme" aria-label="Toggle theme" disabled={preferences.loading||preferences.saving} onClick={toggleTheme}>{theme==='dark'?<Sun size={17}/>:<Moon size={17}/>}</button>
        <button className="icon-button" title="Settings" aria-label="Settings" onClick={()=>setSettings(true)}><Settings2 size={17}/></button>
        {publicDemo && <span className="demo-label" title="Public demo sends real REST requests to JSONPlaceholder and read-only GraphQL queries to Countries GraphQL.">PUBLIC DEMO</span>}
        {demoMode ? <>
          <span className="demo-label" title="Offline workspace preview; not authenticated">UI DEMO</span>
          {onExit && <button className="icon-button exit-button" aria-label="Exit preview" title="Exit preview" disabled={exitPending} onClick={()=>void onExit()}><LogOut size={17}/></button>}
        </> : <AccountMenu accountName={accountName ?? 'Local owner'} pending={exitPending}
          onLogout={onExit ? ()=>{if(organization.dirty)setOrganizationAction({type:'signout'});else void onExit()} : undefined} />}
        </div>
      </div>
    </header>

    {demoMode&&<div className="demo-banner"><CircleHelp size={15}/> Offline UI preview · not signed in · nothing is saved to the server.</div>}
    {exitError&&<div className="demo-banner" role="alert">{exitError}</div>}
    {(organization.error||organizationError)&&<div className="workspace-state-banner" role="alert">{organization.error||organizationError}{organization.conflict&&<button className="small-button" onClick={reloadWorkspace}>Reload server version</button>}</div>}
    <div className="workbench">
      <nav className="rail" aria-label="Secondary navigation">
        {[['collections',Layers3,'Collections'],['environments',ListTree,'Environments'],['history',History,'History']].map(([id,Icon,label])=>{const I=Icon as typeof Layers3;return <button key={id as string} className={side===id&&sidebar?'active':''} title={label as string} aria-label={label as string} onClick={()=>{setSide(id as string);setSidebar(mobile&&side===id?!sidebar:true)}}><I size={21} strokeWidth={1.7}/></button>})}
        <div className="rail-bottom"><button title="About Endpoint" aria-label="About Endpoint" onClick={()=>setSettings(true)}><CircleHelp size={20}/></button><button title={sidebar?'Collapse sidebar':'Expand sidebar'} aria-label={sidebar?'Collapse sidebar':'Expand sidebar'} aria-expanded={sidebar} onClick={()=>setSidebar(!sidebar)}>{sidebar?<PanelLeftClose size={20}/>:<PanelLeftOpen size={20}/>}</button></div>
      </nav>
      {sidebar&&<aside className="sidebar">
        <div className="sidebar-title"><span>{side==='collections'?'COLLECTIONS':side==='environments'?'ENVIRONMENTS':'HISTORY'}</span>{side==='collections'&&<button className="icon-button" title="New collection" aria-label="New collection" disabled={!organization.loaded||organization.loading} onClick={()=>setOrganizationAction({type:'collection'})}><Plus size={16}/></button>}</div>
        {side==='collections'&&(organization.loaded&&!organization.loading?<WorkspaceTree document={data} activeId={active} onOpen={openRequest} onNewCollection={()=>setOrganizationAction({type:'collection'})} onNewFolder={target=>setOrganizationAction({type:'folder',target})} onNewRequest={newRequest} onRename={item=>setOrganizationAction({type:'rename',item})} onDelete={item=>setOrganizationAction({type:'delete',item})} onMove={id=>setOrganizationAction({type:'move',id})} onDuplicate={duplicateRequest} onRunCollection={openCollectionRunner}/>:<div className="empty-sidebar"><Layers3 size={28}/><b>{organization.loading?'Loading workspace…':'Workspace unavailable'}</b><p>Use Reload to retrieve the saved workspace.</p></div>)}
        {side==='environments'&&<div className="side-content">
          {data.environments.map(environment=><button className={'environment-row '+(env===environment.id?'active':'')} key={environment.id} onClick={()=>setEnv(environment.id)}><span className={'status-dot '+(env===environment.id?'green':'violet')}/><div><b>{environment.name}</b><small>{environmentRows(environment.baseUrl,environment.variables).length} variables</small></div>{env===environment.id&&<Check size={15}/>}</button>)}
          {organization.loaded&&!organization.loading&&<div className="environment-actions"><button className="small-button" disabled={data.environments.length>=30} onClick={()=>setOrganizationAction({type:'environment'})}><Plus size={12}/> New</button>{selectedEnvironment&&<><button className="small-button" onClick={()=>setOrganizationAction({type:'rename-environment',id:env})}>Rename</button><button className="small-button danger-text" onClick={()=>setOrganizationAction({type:'delete-environment',id:env})}>Delete</button></>}</div>}
          {selectedEnvironment?<EnvironmentEditor name={envName} rows={environmentRows(selectedEnvironment.baseUrl,selectedEnvironment.variables)} diagnostic={environmentDiagnostic} onRows={variables=>updateEnvironment({variables,baseUrl:undefined})}/>:<p className="empty-environment">No environment selected. Absolute URLs can still be used.</p>}
        </div>}
        {side==='history'&&<HistoryPanel demoMode={demoMode} refreshKey={historyRefresh}/>}
        <div className="sidebar-foot"><div className="workspace-indicator"><span className="workspace-cube"><Layers3 size={15}/></span><div><b>My Workspace</b><small>{demoMode?"Demo • Unsaved":"Local • Single owner"}</small></div></div></div>
      </aside>}

      <main className="main-area">
        <div className="breadcrumb"><span><Globe2 size={17}/></span><span>API workspace</span><ChevronRight size={13}/><b>{activeCollection?.name??'My Workspace'}</b><span className="breadcrumb-right"><div className="env-selector"><button className="environment-button" onClick={()=>setEnvOpen(!envOpen)} aria-expanded={envOpen}><span className="status-dot green"/>{envName}<ChevronDown size={14}/></button>{envOpen&&<div className="dropdown" role="menu">{<button role="menuitem" onClick={()=>{setEnv("");setEnvOpen(false)}}>No environment{!env&&<Check size={14}/>}</button>}{data.environments.map(e=><button key={e.id} role="menuitem" onClick={()=>{setEnv(e.id);setEnvOpen(false)}}>{e.name}{e.id===env&&<Check size={14}/>}</button>)}</div>}</div></span></div>
        <>
          <div className="request-tabs">{tabs.map(id=>{const r=requests.find(item=>item.id===id);if(!r)return null;return <div key={id} className={'request-tab '+(id===active?'active':'')}><button className="tab-title" title={r.name+" · double-click to rename"} onClick={()=>openRequest(id)} onDoubleClick={()=>{openRequest(id);if(!mobile)setRenaming(id)}}><span className={'method method-'+(r.language==='graphql'?'GQL':r.method)}>{r.language==='graphql'?'GQL':methodText(r.method)}</span><span>{r.name}</span></button><button className="tab-close" aria-label={'Close '+r.name} onClick={()=>closeTab(id)}><X size={13}/></button></div>})}<button className="add-tab" aria-label="New request tab" title="New request tab" disabled={!organization.loaded||organization.loading} onClick={()=>newRequest()}><Plus size={17}/></button></div>
          {!draft.id||tabs.length===0||organization.loading?<div className="main-empty"><Globe2 size={36}/><h2>{organization.loading?"Loading workspace…":"No request open"}</h2><p>Open a request from your collection or start a blank request.</p><div className="empty-request-actions"><button className="primary" disabled={!organization.loaded||organization.loading} onClick={()=>createRequest('rest')}><Plus size={15}/>REST request</button><button className="primary" disabled={!organization.loaded||organization.loading} onClick={()=>createRequest('graphql')}><Plus size={15}/>GraphQL request</button></div></div>:<>
            <div className="request-header"><div className="request-eyebrow"><RequestName key={draft.id} name={draft.name} editing={renaming===draft.id} onEdit={()=>setRenaming(draft.id)} onSave={name=>{updateDraft({name});setRenaming(null)}} onCancel={()=>setRenaming(null)}/><span className="draft-badge">{demoMode?"DEMO DRAFT":organization.dirty?"UNSAVED":"SAVED"}</span><div className="protocol-switch" role="group" aria-label="Request protocol"><button aria-pressed={draft.language!=='graphql'} onClick={()=>switchProtocol('rest')}>REST</button><button aria-pressed={draft.language==='graphql'} onClick={()=>switchProtocol('graphql')}>GraphQL</button></div></div><div className="address-row">
                <select aria-label="HTTP method" value={draft.method} disabled={draft.language==='graphql'} className={'method-select method-'+draft.method} onChange={e=>updateDraft({method:e.target.value as Method})}>{methods.map(m=><option key={m}>{m}</option>)}</select>
                <input aria-label="Request URL" maxLength={4096} placeholder="Enter an HTTP request URL" value={draft.url} onChange={e=>updateDraft({url:e.target.value})}/>
              <button className="send-button" disabled={!canExecute&&!execution?.pending} title={execution?.pending?'Cancel request':demoMode?'Sign in to execute HTTP requests':!canExecute?'Backend unavailable':'Execute HTTP request (Ctrl/Cmd+Enter)'} onClick={()=>execution?.pending?controllers.current.get(draft.id)?.abort():void sendRequest()}>{execution?.pending?'Cancel':'Send'} {execution?.pending?<X size={16}/>:<ArrowRight size={16}/>}</button></div>
              <div className="resolved-url"><Globe2 size={13}/><span title={requestDiagnostic||resolvedUrl} className={requestDiagnostic?'url-diagnostic':''}>{requestDiagnostic||resolvedUrl||'Enter a request URL'}</span><button className="small-button runner-open" title={publicDemo&&draft.language==='graphql'?'Public GraphQL demo permits single requests only':'Open runner (Ctrl/Cmd+Shift+Enter)'} onClick={openRequestRunner} disabled={execution?.pending||!organization.loaded||organization.loading||(publicDemo&&draft.language==='graphql')}><Play size={12}/> Runner</button><button className="icon-button layout-toggle" title={layout==="side"?"Stack request and response":"Place request and response side by side"} aria-label={layout==="side"?"Stack request and response":"Place request and response side by side"} disabled={preferences.loading||preferences.saving} onClick={()=>void preferences.save({...preferences.value,layout:layout==="side"?"stacked":"side"}).then(ok=>{if(!ok)setSettings(true)})}>{layout==="side"?<PanelsTopLeft size={16}/>:<Columns2 size={16}/>}</button>{mobile&&<button className="small-button response-jump" onClick={()=>document.querySelector('.response-pane')?.scrollIntoView({block:'start'})}>View response</button>}<span className="milestone">{demoMode?'UI demo · execution disabled':canExecute?(draft.language==='graphql'?'GraphQL execution ready':'REST execution ready'):'Backend unavailable'}</span></div>
            </div>
            <div className={"editor-split "+(layout==="stacked"?"stacked":"")} style={layout==="stacked"?{gridTemplateRows:`minmax(130px,${split}fr) 7px minmax(130px,${100-split}fr)`}:{gridTemplateColumns:`minmax(280px,${split}fr) 7px minmax(300px,${100-split}fr)`}}>
              <section className="editor-pane request-pane">
                <div className="pane-heading"><div><span className="pane-icon"><Code2 size={16}/></span><h2>Request</h2></div><span className="pane-label">CONFIGURATION</span></div>
                <nav className="section-tabs" aria-label="Request configuration">{requestSections.map(s=><button key={s} className={requestSection===s?'active':''} onClick={()=>setRequestSection(s)}>{s}{s==='Params'&&<small>{query.filter(q=>q.enabled).length}</small>}</button>)}</nav>
                {requestSection==='Params'&&<KeyValueEditor key={draft.id+'params'} kind="parameter" title="Query parameters" rows={query} onChange={setQuery} help="Enabled query parameters are appended to the resolved URL."/>}
                {requestSection==='Headers'&&<KeyValueEditor key={draft.id+'headers'} kind="header" title="Request headers" rows={headers} onChange={setHeaders} help="Enabled headers are sent with your request; workspace exports sanitize credentials."/>}
                {requestSection==='Body'&&<div className="pane-content body-editor-content"><div className="subheading"><b>Request body</b>{draft.language!=='graphql'&&<label className="body-language">Syntax <select aria-label="Request body language" value={draft.language} onChange={e=>updateDraft({language:e.target.value as EditorLanguage})}><option value="json">JSON</option><option value="plaintext">Text</option><option value="xml">XML</option><option value="html">HTML</option></select></label>}</div>
                {draft.language==='graphql'?<GraphQlEditor key={draft.id} body={draft.body} theme={theme} onChange={body=>updateDraft({body})} onIntrospect={()=>void sendRequest(true)} disabled={!canExecute||execution?.pending===true||!!runner||!!collectionRun} publicDemo={publicDemo}/>:<>
                <LazyEditor key={draft.id} label="Request body" value={draft.body??''} theme={theme} language={draft.language} onChange={body=>updateDraft({body})}/>
                <p className="help-text">Diagnostics are advisory. Send intentionally invalid JSON if needed. GET and HEAD requests do not include a body. Ctrl/Cmd+Enter sends; Ctrl/Cmd+Shift+Enter opens the runner.</p></>}</div>}

                {requestSection==='Auth'&&<AuthEditor key={draft.id} auth={draft.auth} publicDemo={publicDemo||demoMode} onChange={auth=>updateDraft({auth})}/>}
                {requestSection==='Tests'&&<AssertionEditor key={draft.id} assertions={draft.assertions??[]} onChange={assertions=>updateDraft({assertions})}/>}
                {requestSection==='Docs'&&<div className="pane-content notes-editor"><div className="subheading"><b>Request notes</b><small>{(draft.description??'').length}/8000</small></div><textarea aria-label="Request notes" maxLength={8000} value={draft.description??''} onChange={e=>updateDraft({description:e.target.value})} placeholder="What does this request do? Record usage, expected behavior or troubleshooting notes."/><p className="help-text">Notes are stored with this request. They are not sent to the API or included in sanitized exports.</p></div>}
                {requestSection==='Code'&&<RequestCode key={draft.id} request={codeRequest} diagnostic={requestDiagnostic}/>}
                {requestSection==='Settings'&&<div className="pane-content"><div className="subheading"><b>Execution settings</b></div><label className="timeout-setting">Request timeout (seconds)<input type="number" min={1} max={30} value={Number.isNaN(draft.timeoutSeconds)?'':draft.timeoutSeconds} onChange={e=>setTimeoutSeconds(e.target.valueAsNumber)}/></label><p className="help-text">Timeout is enforced by the local server. Redirects and destinations are subject to server security policy.</p></div>}
                <div className="pane-foot"><span><span className="status-dot muted"/> {demoMode?"Demo · not persisted":organization.dirty?"Unsaved changes":"Saved locally"}</span><span>{execution?.pending?"Sending…":execution?.response?"Response received":"Not executed"}</span></div>
              </section>
              <div className="splitter" role="separator" tabIndex={0} aria-label="Resize request and response panels" aria-orientation={layout==="stacked"?"horizontal":"vertical"} onKeyDown={e=>{if(e.key===(layout==="stacked"?"ArrowUp":"ArrowLeft"))setSplit(s=>Math.max(30,s-3));if(e.key===(layout==="stacked"?"ArrowDown":"ArrowRight"))setSplit(s=>Math.min(70,s+3))}} onPointerDown={e=>{const start=layout==="stacked"?e.clientY:e.clientX;const initial=split;const width=layout==="stacked"?e.currentTarget.parentElement!.clientHeight:e.currentTarget.parentElement!.clientWidth;e.currentTarget.setPointerCapture(e.pointerId);const el=e.currentTarget;el.onpointermove=ev=>setSplit(Math.min(70,Math.max(30,initial+((layout==="stacked"?ev.clientY:ev.clientX)-start)/width*100)));el.onpointerup=()=>{el.onpointermove=null;el.onpointerup=null}}}/>
              <ResponseViewer theme={theme} response={execution?.response} error={execution?.error} pending={execution?.pending} cancelled={execution?.cancelled} testResults={execution?.testResults} section={responseSection} onSection={setResponseSection}/>
            </div>
          </>}
        </>
      </main>
    </div>
    <footer className="statusbar"><div><span className="footer-app"><Zap size={12}/> Endpoint v{version}</span><span className="footer-divider"/><span><Database size={13}/> PostgreSQL: {healthy?'connected':health?'unavailable':'not connected'}</span></div><div><span>REST + GraphQL</span><span className="footer-divider"/><span>{demoMode?"Preview · not authenticated":"Local developer workspace"}</span></div></footer>
    {protocolChooser&&<RequestProtocolDialog onClose={()=>setProtocolChooser(null)} onChoose={protocol=>{const target=protocolChooser.target;setProtocolChooser(null);createRequest(protocol,target)}}/>}
    {organizationAction&&<OrganizationDialog action={organizationAction} document={data} onCancel={()=>setOrganizationAction(null)} onConfirm={confirmOrganization}/>}
    {exchange&&<ExchangeDialog document={data} demoMode={demoMode} onClose={()=>setExchange(false)} onImport={value=>organization.setDocument(value)}/>}
    {collectionRun&&<CollectionRunner name={collectionRun.name} items={collectionRun.items} workspaceId={workspaceId} enabled={canExecute} onClose={()=>setCollectionRun(null)} onResult={onCollectionResult}/>}
    {runner&&<RequestRunner request={runner.request} displayUrl={runner.displayUrl} enabled={canExecute} onClose={()=>setRunner(null)} onResponse={onRunnerResponse}/>}
    {settings&&<SettingsDialog preferences={preferences.value} loading={preferences.loading} saving={preferences.saving} error={preferences.error} accountName={accountName} health={health} status={status} version={version} demoMode={demoMode} onSave={preferences.save} onRetry={preferences.reload} onClose={()=>setSettings(false)} />}
  </div>
}
function App(props:AppProps){
  if(props.demoMode)return <WorkspaceApp {...props}/>
  return <AccountWorkspaceHost accountName={props.accountName??'owner'}>{selection=>
    <WorkspaceApp {...props} key={selection.active.id} selection={selection}/>
  }</AccountWorkspaceHost>
}

export default App
