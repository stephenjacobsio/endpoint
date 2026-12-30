import { createContext, useContext } from 'react'

export interface AccountWorkspace { id: string; name: string }
export const WorkspaceIdContext = createContext<string | undefined>(undefined)
export const useActiveWorkspaceId = () => useContext(WorkspaceIdContext)


async function call<T>(method = 'GET', id?: string, name?: string): Promise<T> {
  const response = await fetch('/api/workspaces' + (id ? '/' + encodeURIComponent(id) : ''), {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    headers: {Accept: 'application/json', ...(method === 'GET' ? {} : {'Content-Type':'application/json','X-Endpoint-CSRF':'1'})},
    ...(method === 'GET' ? {} : {body: JSON.stringify(name === undefined ? {} : {name})})
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null)
    throw new Error(detail?.error || (response.status === 401 ? 'Sign in again to manage workspaces.' : 'Unable to manage workspaces.'))
  }
  return response.json()
}

export const listAccountWorkspaces = () => call<AccountWorkspace[]>()
export const createAccountWorkspace = (name: string) => call<AccountWorkspace>('POST', undefined, name)
export const renameAccountWorkspace = (id: string, name: string) => call<AccountWorkspace>('PUT', id, name)
export const deleteAccountWorkspace = (id: string) => call<{deleted:boolean}>('DELETE', id)
