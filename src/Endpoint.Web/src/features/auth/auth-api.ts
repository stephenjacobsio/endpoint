export interface AuthStatus {
  initialized: boolean
  authenticated: boolean
  username?: string
  registrationEnabled?: boolean
  publicDemo?: boolean
  twoFactorEnabled?: boolean
}

export async function getAuthStatus(signal?: AbortSignal): Promise<AuthStatus> {
  const timeout = AbortSignal.timeout(8_000)
  const response = await fetch('/api/auth/status', {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, credentials: 'same-origin', cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Authentication service unavailable.')
  }
  const value: unknown = await response.json()
  if (!value || typeof value !== 'object' || !('initialized' in value) ||
    typeof value.initialized !== 'boolean' || !('authenticated' in value) ||
    typeof value.authenticated !== 'boolean' ||
    (value.authenticated && (!value.initialized || !('username' in value) || typeof value.username !== 'string' || !value.username.trim()))) {
    throw new Error('Invalid authentication status.')
  }
  return value as AuthStatus
}

export async function authMutation(action: 'setup' | 'signup' | 'login' | 'logout', credentials?: {
  username: string; password: string; secondFactor?: string
}): Promise<void> {
  const response = await fetch('/api/auth/' + action, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-Endpoint-CSRF': '1' },
    body: JSON.stringify(credentials ?? {}),
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    if (response.status === 429) throw new Error('Too many attempts. Wait a minute and try again.')
    const error = response.headers.get('content-type')?.includes('application/json')
      ? await response.json().catch(() => null) : null
    if (error?.code === "two_factor_required") throw new TwoFactorRequiredError(error.error)
    throw new Error(typeof error?.error === 'string' ? error.error
      : 'Authentication service unavailable. Try again.')
  }
}

export class TwoFactorRequiredError extends Error {}

export async function mfaRequest<T>(action: 'status' | 'setup' | 'enable' | 'disable', body?: {
  password: string; enrollment?: string; code?: string
}): Promise<T> {
  const response = await fetch('/api/auth/mfa/' + action, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Endpoint-CSRF': '1' },
    ...(body ? {body: JSON.stringify(body)} : {}),
  })
  const result = response.headers.get('content-type')?.includes('application/json') ? await response.json().catch(() => null) : null
  if (response.status === 429) throw new Error('Too many attempts. Wait and try again.')
  if (!response.ok || !result) throw new Error(typeof result?.error === 'string' ? result.error : 'Account security unavailable. Please try again.')
  return result as T
}
