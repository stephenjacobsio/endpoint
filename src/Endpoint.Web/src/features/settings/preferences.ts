import { useEffect, useRef, useState } from 'react'
import type { Theme } from '../../types/workspace'

export interface AppPreferences {
  theme: Theme
  layout: 'side' | 'stacked'
  defaultTimeoutSeconds: number
}
export const defaultPreferences: AppPreferences = {theme:'dark', layout:'side', defaultTimeoutSeconds:15}

function validatePreferences(value: unknown): AppPreferences {
  const p = value as Partial<AppPreferences> | null
  if (!p || (p.theme !== 'dark' && p.theme !== 'light') || (p.layout !== 'side' && p.layout !== 'stacked')
      || !Number.isInteger(p.defaultTimeoutSeconds) || p.defaultTimeoutSeconds! < 1 || p.defaultTimeoutSeconds! > 30)
    throw new Error('Invalid preferences response')
  return p as AppPreferences
}

async function fetchPreferences(signal?:AbortSignal, update?:AppPreferences) {
  const response = await fetch('/api/preferences', update ? {
    signal, method:'PUT', headers:{'Content-Type':'application/json','X-Endpoint-CSRF':'1'}, body:JSON.stringify(update)
  } : {signal, headers:{Accept:'application/json'}})
  if (!response.ok) throw new Error('Preferences could not be saved or loaded. Check your connection and try again.')
  return validatePreferences(await response.json())
}

export function useAppPreferences(demoMode: boolean) {
  // Offline preview preferences are ephemeral. Authenticated preferences are read
  // from the account, never shared with another user's browser local storage.
  const [value,setValue]=useState(defaultPreferences)
  const [loading,setLoading]=useState(!demoMode)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [retry,setRetry]=useState(0)
  const inFlight=useRef(false)
  useEffect(()=>{
    if (demoMode) return
    const abort = new AbortController()
    setLoading(true);setError('')
    void fetchPreferences(abort.signal).then(p=>{if(!abort.signal.aborted)setValue(p)}).catch(e=>{
      if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Unable to load preferences.')
    }).finally(()=>{if(!abort.signal.aborted)setLoading(false)})
    return ()=>abort.abort()
  },[demoMode,retry])
  async function save(next:AppPreferences) {
    if (loading || inFlight.current) return false
    inFlight.current=true;setSaving(true);setError('')
    try {
      setValue(demoMode ? next : await fetchPreferences(undefined,next))
      return true
    } catch(e) {
      setError(e instanceof Error?e.message:'Unable to save preferences.')
      return false
    } finally {inFlight.current=false;setSaving(false)}
  }
  return {value,loading,saving,error,save,reload:()=>setRetry(n=>n+1)}
}
