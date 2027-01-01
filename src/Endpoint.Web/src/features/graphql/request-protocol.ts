import type { WorkspaceRequest } from '../organization/workspace-model'
import { emptyGraphQlDraft, readGraphQlDraft, writeGraphQlDraft } from './graphql-request'

export type RequestProtocol = 'rest' | 'graphql'
export const protocolOf = (request: Pick<WorkspaceRequest, 'language'>): RequestProtocol =>
  request.language === 'graphql' ? 'graphql' : 'rest'

export function newProtocolDraft(protocol: RequestProtocol): Pick<WorkspaceRequest,'language'|'method'|'body'> {
  return protocol === 'graphql'
    ? {language:'graphql',method:'POST',body:writeGraphQlDraft(emptyGraphQlDraft())}
    : {language:'json',method:'GET',body:''}
}

function isGraphQlEnvelope(body:string):boolean {
  try {
    const value:unknown=JSON.parse(body)
    if (!value || typeof value!=='object' || Array.isArray(value)) return false
    const data=value as Record<string,unknown>
    return Object.keys(data).every(key=>['query','variables','operationName'].includes(key))
      && typeof data.query==='string'
      && (data.variables==null||typeof data.variables==='string'||(typeof data.variables==='object'&&!Array.isArray(data.variables)))
      && (data.operationName==null||typeof data.operationName==='string')
  } catch {return false}
}

/** A protocol change is explicit, preserving valid GraphQL envelopes and never silently dropping a REST body. */
export function changeProtocol(draft: Pick<WorkspaceRequest,'method'|'language'|'body'>, protocol: RequestProtocol):
  {patch: Partial<WorkspaceRequest>; requiresConfirmation: boolean} {
  if(protocolOf(draft)===protocol) return {patch:{},requiresConfirmation:false}
  if(protocol==='graphql'){
    const existing=draft.body??''
    const compatible=isGraphQlEnvelope(existing)
    return {
      patch:{method:'POST',language:'graphql',body:writeGraphQlDraft(compatible?readGraphQlDraft(existing):emptyGraphQlDraft())},
      requiresConfirmation:!!existing.trim()&&!compatible
    }
  }
  const graph=readGraphQlDraft(draft.body)
  // An unfinished variables editor must survive switching; keeping its raw
  // serialized form permits restoring that draft if GraphQL is selected again.
  let body=draft.body??''
  try {
    body=JSON.stringify({query:graph.query,variables:graph.variables.trim()?JSON.parse(graph.variables):{},...(graph.operationName?{operationName:graph.operationName}:{})},null,2)
  } catch { /* Keep unfinished variables text. */ }
  return {patch:{language:'json',method:'POST',body},requiresConfirmation:false}
}
