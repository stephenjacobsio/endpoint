import type { Method } from '../../types/workspace'

export interface KeyValue { key: string; value: string; enabled: boolean }
export interface RestRequest {
  method: Method
  url: string
  headers: KeyValue[]
  body: string | null
  timeoutSeconds: number
}
export interface RestResponse {
  statusCode: number
  statusText: string
  elapsedMs: number
  body: string
  headers: { key: string; value: string }[]
  truncated: boolean
  error?: string
  historyWarning?: string
}
export interface RunResult { iteration: number; statusCode?: number; elapsedMs: number; error?: string }
export interface RunStatus {
  id: string; state: string; total: number; completed: number; succeeded: number; failed: number
  startedAt: string; finishedAt?: string
  results: RunResult[]
  lastResponse?: RestResponse
}
export interface RunOptions {
  count: number
  intervalSeconds: number
  confirmNonIdempotent: boolean
}
export const requiresRepeatConfirmation = (method: Method) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)
export const runIsActive = (run: RunStatus) => ['queued', 'pending', 'running', 'cancelling', 'canceling'].includes(run.state.toLowerCase()) || (run.state.toLowerCase() === 'cancelled' && !run.finishedAt)
export function latencyStats(results: RunResult[]) {
  const times = results.map(result=>result.elapsedMs).filter(Number.isFinite)
  if (!times.length) return null
  const sorted=[...times].sort((a,b)=>a-b)
  return {average:times.reduce((sum,n)=>sum+n,0)/times.length,min:sorted[0],p95:sorted[Math.ceil(0.95*sorted.length)-1],max:sorted[sorted.length-1]}
}
export const durationUpperBound = (count: number, interval: number, timeout: number) => count * timeout + (count - 1) * interval

export function resolveRequestUrl(raw: string, query: KeyValue[]): string {
  const value = raw.trim()
  if (!value || value.includes('{{')) throw new Error('Enter an absolute HTTP or HTTPS URL or resolve all variables.')
  let url: URL
  try { url = new URL(value) } catch { throw new Error('Enter a valid absolute HTTP or HTTPS URL.') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only HTTP and HTTPS URLs are supported.')
  if (url.username || url.password) throw new Error('Credentials are not allowed in request URLs.')
  for (const param of query) if (param.enabled && param.key.trim()) url.searchParams.append(param.key, param.value)
  url.hash = ''
  return url.href
}

const jsonHeaders = { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Endpoint-CSRF': '1' }
async function call<T>(path: string, method: 'GET'|'POST'|'DELETE', payload?: unknown, timeout = 15_000, workspaceId?:string, signal?:AbortSignal): Promise<T> {
  const response = await fetch('/api/rest/' + path, {
    credentials: 'same-origin', cache: 'no-store', signal: signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout), method,
    ...(method === 'GET' ? { headers: { Accept: 'application/json',...(workspaceId ? {'X-Endpoint-Workspace': workspaceId} : {}) } } : { headers: {...jsonHeaders,...(workspaceId ? {'X-Endpoint-Workspace': workspaceId} : {})}, body: JSON.stringify(payload ?? {}) }),
  })
  const isJson = response.headers.get('content-type')?.includes('application/json') || response.headers.get('content-type')?.includes('application/problem+json')
  if (!isJson) throw new Error(response.status === 401 ? 'Session expired. Sign in again.' : 'The REST service is not available.')
  const json = await response.json()
  if (!response.ok) throw new Error(typeof json?.error === 'string' ? json.error : typeof json?.detail === 'string' ? json.detail : 'Request failed (' + response.status + ').')
  return json as T
}
function validateResponse(value: RestResponse): RestResponse {
  if (!value || typeof value.statusCode !== 'number' || typeof value.elapsedMs !== 'number' ||
      typeof value.body !== 'string' || !Array.isArray(value.headers)) throw new Error('Invalid response from the REST service.')
  return value
}
function validateRun(value: RunStatus): RunStatus {
  if (!value || typeof value.id !== 'string' || typeof value.state !== 'string' || !Array.isArray(value.results) ||
     typeof value.total !== 'number' || typeof value.completed !== 'number') throw new Error('Invalid request runner response.')
  return value
}
export async function executeRequest(request: RestRequest,workspaceId?:string,signal?:AbortSignal) {
  return validateResponse(await call<RestResponse>('execute', 'POST', request, (request.timeoutSeconds + 8) * 1000,workspaceId,signal))
}
export async function startRun(request: RestRequest, options: RunOptions,workspaceId?:string) {
  return validateRun(await call<RunStatus>('runs', 'POST', {request, ...options},undefined,workspaceId))
}
export async function getRun(id: string,workspaceId?:string) {
  return validateRun(await call<RunStatus>('runs/' + encodeURIComponent(id), 'GET',undefined,undefined,workspaceId))
}
export async function cancelRun(id: string,workspaceId?:string) {
  return validateRun(await call<RunStatus>('runs/' + encodeURIComponent(id), 'DELETE',undefined,undefined,workspaceId))
}
