import type { WorkspaceDocument, WorkspaceVersion } from './workspace-model'
export type ExchangeFormat='postman'|'openapi'
export interface HistoryEntry {id:string;createdAt:string;method:string;destination:string;statusCode:number|null;elapsedMs:number;error?:string|null;runId?:string|null}
export interface ImportPreview {workspace:WorkspaceDocument;warnings:string[]}
export interface ExportDocument {document:string;warnings:string[]}
export class WorkspaceError extends Error {
  public readonly status:number
  constructor(message:string,status:number){super(message);this.status=status}
}
async function call<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
  const timeout=AbortSignal.timeout(20_000)
  const response=await fetch('/api/'+path,{method,credentials:'same-origin',cache:'no-store',
    signal:signal?AbortSignal.any([signal,timeout]):timeout,
    headers:method==='GET'?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json','X-Endpoint-CSRF':'1'},
    ...(method==='GET'?{}:{body:JSON.stringify(body??{})})})
  if(response.status===401)throw new WorkspaceError('Your session expired. Please sign in again.',401)
  if(response.status===409)throw new WorkspaceError('Workspace changed on the server. Your edits are still local.',409)
  if(response.status===204&&response.ok)return undefined as T
  if(!response.headers.get('content-type')?.includes('json'))throw new WorkspaceError('Workspace service unavailable.',response.status)
  const value=await response.json()
  if(!response.ok)throw new WorkspaceError(typeof value?.error==='string'?value.error:typeof value?.detail==='string'?value.detail:'Workspace operation failed ('+response.status+').',response.status)
  return value as T
}
export function loadWorkspace(signal?:AbortSignal){return call<WorkspaceVersion>('workspace','GET',undefined,signal)}
export function saveWorkspace(value:WorkspaceVersion){return call<WorkspaceVersion>('workspace','PUT',value)}
export function loadHistory(signal?:AbortSignal){return call<{entries:HistoryEntry[]}>('history','GET',undefined,signal)}
export function clearHistory(){return call<unknown>('history','DELETE',{})}
export function importWorkspace(format:ExchangeFormat,document:string){return call<ImportPreview>('workspace/import','POST',{format,document})}
export function exportWorkspace(format:ExchangeFormat,workspace:WorkspaceDocument){return call<ExportDocument>('workspace/export','POST',{format,workspace})}
