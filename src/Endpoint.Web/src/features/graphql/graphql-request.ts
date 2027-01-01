import type { RestRequest } from '../rest/rest-api'

export interface GraphQlDraft { query: string; variables: string; operationName: string }
export const emptyGraphQlDraft = (): GraphQlDraft => ({query:'', variables:'', operationName:''})
/** Stored within the encrypted workspace request body, retaining even unfinished variable JSON. */
export function readGraphQlDraft(body?: string | null): GraphQlDraft {
  if (!body) return emptyGraphQlDraft()
  try {
    const parsed = JSON.parse(body)
    return {
      query: typeof parsed.query === 'string' ? parsed.query : '',
      variables: typeof parsed.variables === 'string' ? parsed.variables : parsed.variables == null ? '' : JSON.stringify(parsed.variables,null,2),
      operationName: typeof parsed.operationName === 'string' ? parsed.operationName : '',
    }
  } catch { return emptyGraphQlDraft() }
}
export function writeGraphQlDraft(draft: GraphQlDraft): string { return JSON.stringify(draft) }

const schemaQuery = 'query EndpointSchema { __schema { queryType { name } mutationType { name } subscriptionType { name } types { kind name description fields(includeDeprecated: true) { name description isDeprecated deprecationReason args { name description defaultValue type { ...TypeRef } } type { ...TypeRef } } inputFields { name description defaultValue type { ...TypeRef } } enumValues(includeDeprecated: true) { name description isDeprecated deprecationReason } interfaces { name } possibleTypes { name } } } } fragment TypeRef on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } }'
const demoSchemaQuery = 'query EndpointDemoSchema { __schema { queryType { name } types { kind name fields { name type { kind name } args { name } } } } }'
export function graphQlPayload(draft: GraphQlDraft, resolve: (value:string)=>string, introspection=false,publicDemo=false): string {
  if (introspection) return JSON.stringify(publicDemo?{query:demoSchemaQuery,operationName:'EndpointDemoSchema'}:{query:schemaQuery,operationName:'EndpointSchema'})
  const query=resolve(draft.query)
  if (!query.trim()) throw new Error('Enter a GraphQL query or mutation.')
  let variables: unknown = {}
  const raw=draft.variables.trim()
  if (raw) {
    try { variables=JSON.parse(resolve(raw)) } catch { throw new Error('GraphQL variables must be valid JSON. Check unresolved environment variables and JSON syntax.') }
    if (!variables || typeof variables !== 'object' || Array.isArray(variables)) throw new Error('GraphQL variables must be a JSON object.')
  }
  const operationName=resolve(draft.operationName).trim()
  if (operationName && !/^[_A-Za-z][_0-9A-Za-z]*$/.test(operationName)) throw new Error('GraphQL operation name must be a valid GraphQL name.')
  return JSON.stringify({query,variables,...(operationName?{operationName}:{})})
}
export function graphQlRequest(request: RestRequest, body: string): RestRequest {
  const headers=request.headers.filter(h=>h.key.toLowerCase()!=='content-type')
  headers.push({key:'Content-Type',value:'application/json',enabled:true})
  if (!headers.some(h=>h.key.toLowerCase()==='accept'&&h.enabled)) headers.push({key:'Accept',value:'application/graphql-response+json, application/json',enabled:true})
  return {...request,method:'POST',headers,body}
}
