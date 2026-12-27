import type { Health, Theme } from '../types/workspace'
export async function getHealth(signal?: AbortSignal): Promise<Health> {
  const response = await fetch('/api/health', { signal, headers: { Accept: 'application/json' } })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Backend unavailable')
  const data = await response.json() as Health
  if (typeof data.database !== 'string' || typeof data.status !== 'string') throw new Error('Invalid health response')
  return data
}
export async function saveTheme(theme: Theme) {
  const response = await fetch('/api/preferences', { method: 'PUT', body: JSON.stringify({theme}), headers: { 'Content-Type': 'application/json', 'X-Endpoint-CSRF': '1' } })
  if (!response.ok) throw new Error('Preference storage unavailable')
}
