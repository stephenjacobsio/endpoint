import type { KeyValue } from './rest-api'

export type AuthType = 'none' | 'bearer' | 'basic' | 'apiKey'
export interface RequestAuth {
  type: AuthType
  username?: string
  value?: string
  key?: string
  location?: 'header' | 'query'
}

function utf8Base64(value: string): string {
  return btoa(Array.from(new TextEncoder().encode(value), byte => String.fromCharCode(byte)).join(''))
}

/** Generate auth only at execution time. Stored drafts stay templated and encrypted. */
export function applyRequestAuth(auth: RequestAuth | undefined, headers: KeyValue[], query: KeyValue[],
  resolve: (text: string) => string, publicDemo = false): {headers: KeyValue[]; query: KeyValue[]} {
  if (!auth || auth.type === 'none') return {headers, query}
  if (publicDemo) throw new Error('Authentication is available in self-hosted Endpoint only.')
  const value = resolve(auth.value ?? '')
  if (!value || !value.trim()) throw new Error('Enter a credential or select an environment containing it.')
  if (/[\r\n\0]/.test(value)) throw new Error('Authentication value is invalid.')
  if (auth.type === 'basic') {
    const username = resolve(auth.username ?? '')
    if (!username || /[:\r\n\0]/.test(username)) throw new Error('Enter a Basic Auth username without colons or control characters.')
    return {headers: add(headers, 'Authorization', 'Basic ' + utf8Base64(username + ':' + value), true), query}
  }
  if (auth.type === 'bearer')
    return {headers: add(headers, 'Authorization', 'Bearer ' + value, true), query}
  if (auth.type === 'apiKey') {
    const key = resolve(auth.key ?? '').trim()
    if (!key || key.length > 128 || /[\r\n\0]/.test(key)) throw new Error('Enter a valid API key name.')
    return auth.location === 'query'
      ? {headers, query: add(query, key, value, false)}
      : {headers: add(headers, key, value, true), query}
  }
  throw new Error('Unsupported authentication type.')
}

function add(rows: KeyValue[], key: string, value: string, header: boolean): KeyValue[] {
  if (header && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key)) throw new Error('Invalid API key header name.')
  if (rows.some(row => row.enabled && (header ? row.key.toLowerCase() === key.toLowerCase() : row.key === key)))
    throw new Error('Authentication conflicts with an enabled ' + (header ? 'header' : 'query parameter') + '. Remove that duplicate or use No Auth.')
  return [...rows, {key, value, enabled:true}]
}
