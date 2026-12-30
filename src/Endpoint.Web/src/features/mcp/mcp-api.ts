import type { KeyValue } from '../rest/rest-api'
export interface McpServer {id:string;name:string;url:string;headers:KeyValue[]}
export interface McpServerVersion {revision:number;servers:McpServer[]}
export interface McpTool {name:string;description?:string|null;inputSchema:unknown}
export interface McpResource {uri:string;name:string;description?:string|null;mimeType?:string|null}
export interface McpPromptArgument {name:string;description?:string|null;required?:boolean|null}
export interface McpPrompt {name:string;description?:string|null;arguments?:McpPromptArgument[]|null}
export interface McpConnection {connectionId:string;serverName:string;serverVersion:string;protocolVersion?:string|null;capabilities:unknown;tools:McpTool[];resources:McpResource[];prompts:McpPrompt[];truncated?:boolean}
export interface McpResult {content:unknown;isError?:boolean;truncated?:boolean}
export interface McpLog {id:string;createdAt:string;operation:string;status:string;elapsedMs:number}
export class McpError extends Error {
  readonly status:number
  constructor(message:string,status:number){super(message);this.status=status}
}
export function parseArguments(value:string):Record<string,unknown>{
  if(new TextEncoder().encode(value).length>32*1024)throw new Error('Arguments exceed 32 KiB.')
  let parsed:unknown
  try{parsed=JSON.parse(value)}catch{throw new Error('Arguments must be valid JSON.')}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Arguments must be a JSON object.')
  if(Object.keys(parsed).length>100)throw new Error('Arguments may contain at most 100 properties.')
  return parsed as Record<string,unknown>
}
async function call<T>(path:string,method:'GET'|'POST'|'PUT'|'DELETE'='GET',payload?:unknown,signal?:AbortSignal,workspaceId?:string):Promise<T>{
  const timeout=AbortSignal.timeout(method==='POST'?45_000:20_000)
  const response=await fetch('/api/mcp/'+path,{
    method,credentials:'same-origin',cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout,
    headers:method==='GET'?{Accept:'application/json',...(workspaceId ? {'X-Endpoint-Workspace': workspaceId} : {})}:{Accept:'application/json','Content-Type':'application/json','X-Endpoint-CSRF':'1',...(workspaceId ? {'X-Endpoint-Workspace': workspaceId} : {})},
    ...(method==='GET'?{}:{body:JSON.stringify(payload??{})}),
  })
  if(response.status===401)throw new McpError('Your session expired. Please sign in again.',401)
  if(response.status===429)throw new McpError('Too many MCP operations. Wait a minute and try again.',429)
  if(response.status===204&&response.ok)return undefined as T
  if(!response.headers.get('content-type')?.includes('json'))throw new McpError(response.status===409?'MCP operation conflicts with the current server state.':'MCP service unavailable.',response.status)
  const json=await response.json()
  if(!response.ok)throw new McpError(typeof json?.error==='string'?json.error:typeof json?.detail==='string'?json.detail:'MCP operation failed ('+response.status+').',response.status)
  return json as T
}
const connectionPath=(id:string)=>'connections/'+encodeURIComponent(id)
export function loadServers(signal?:AbortSignal,workspaceId?:string){return call<McpServerVersion>('servers','GET',undefined,signal,workspaceId)}
export function saveServers(value:McpServerVersion,workspaceId?:string){return call<McpServerVersion>('servers','PUT',value,undefined,workspaceId)}
export async function connectServer(serverId:string,workspaceId?:string){
  const value=await call<McpConnection>('connect','POST',{serverId},undefined,workspaceId)
  if(!value||typeof value.connectionId!=='string'||!Array.isArray(value.tools)||!Array.isArray(value.resources)||!Array.isArray(value.prompts))throw new Error('Invalid MCP discovery response.')
  return value
}
export function disconnectServer(id:string,workspaceId?:string){return call<unknown>(connectionPath(id),'DELETE',{},undefined,workspaceId)}
export function callTool(id:string,name:string,args:Record<string,unknown>,confirmed:boolean,workspaceId?:string){
  if(!confirmed)throw new Error('Explicit confirmation is required before calling a tool.')
  return call<McpResult>(connectionPath(id)+'/tools/call','POST',{name,arguments:args,confirmed:true},undefined,workspaceId)
}
export function readResource(id:string,uri:string,workspaceId?:string){return call<McpResult>(connectionPath(id)+'/resources/read','POST',{uri},undefined,workspaceId)}
export function getPrompt(id:string,name:string,args:Record<string,unknown>,workspaceId?:string){return call<McpResult>(connectionPath(id)+'/prompts/get','POST',{name,arguments:args},undefined,workspaceId)}
export function loadLogs(id:string,signal?:AbortSignal,workspaceId?:string){return call<{entries:McpLog[]}>(connectionPath(id)+'/logs','GET',undefined,signal,workspaceId)}
