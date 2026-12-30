import { useEffect, useId, useRef, useState } from 'react'
import { Check, Columns2, Globe2, Info, Keyboard, Moon, PanelsTopLeft, Settings2, ShieldCheck, Sun, X } from 'lucide-react'
import type { Health } from '../../types/workspace'
import type { AppPreferences } from './preferences'
import { defaultPreferences } from './preferences'
import { SecurityDialog } from '../auth/SecurityDialog'
import './settings.css'

interface Props {
  preferences: AppPreferences
  loading: boolean
  saving: boolean
  error: string
  accountName?: string
  health: Health | null
  status: string
  version: string
  demoMode: boolean
  onSave: (value:AppPreferences)=>Promise<boolean>
  onRetry: ()=>void
  onClose: ()=>void
}

export function SettingsDialog({preferences,loading,saving,error,accountName,health,status,version,demoMode,onSave,onRetry,onClose}:Props) {
  const dialog=useRef<HTMLDialogElement>(null)
  const title=useId()
  const [draft,setDraft]=useState(preferences)
  const [timeout,setTimeout]=useState(String(preferences.defaultTimeoutSeconds))
  const [saved,setSaved]=useState(false)
  const [securityOpen,setSecurityOpen]=useState(false)
  const wasLoading=useRef(loading)
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close()},[])
  useEffect(()=>{
    if(wasLoading.current&&!loading){setDraft(preferences);setTimeout(String(preferences.defaultTimeoutSeconds))}
    wasLoading.current=loading
  },[loading,preferences])
  const timeoutValid=timeout.trim()!==''&&Number.isInteger(Number(timeout))&&Number(timeout)>=1&&Number(timeout)<=30
  const dirty=draft.theme!==preferences.theme||draft.layout!==preferences.layout||Number(timeout)!==preferences.defaultTimeoutSeconds
  function change(next:Partial<AppPreferences>) {setSaved(false);setDraft(p=>({...p,...next}))}
  function reset(){setDraft(defaultPreferences);setTimeout(String(defaultPreferences.defaultTimeoutSeconds));setSaved(false)}
  async function apply(){
    if(!timeoutValid||loading||saving)return
    if(await onSave({...draft,defaultTimeoutSeconds:Number(timeout)}))setSaved(true)
  }
  return <dialog ref={dialog} className="app-settings-dialog" aria-labelledby={title} onCancel={e=>{e.preventDefault();if(!saving)onClose()}}>
    <header className="app-settings-header"><div className="app-settings-icon"><Settings2 size={22}/></div><div><p>YOUR WORKBENCH</p><h1 id={title}>Settings</h1><span>{demoMode?'Preferences for this preview.':'Preferences apply across all your workspaces.'}</span></div><button type="button" className="icon-button" aria-label="Close settings" onClick={onClose} disabled={saving} autoFocus><X size={22}/></button></header>
    <div className="app-settings-content">
      <section aria-label="Appearance" className="app-settings-section"><div className="app-settings-section-title"><Sun size={17}/><h2>Appearance</h2></div>
        <div className="app-settings-row"><div><h3>Color theme</h3><p>Choose the appearance of your workspace.</p></div><div className="app-settings-options" role="group" aria-label="Color theme">
          <button type="button" aria-pressed={draft.theme==='dark'} onClick={()=>change({theme:'dark'})} disabled={loading||saving}><Moon size={15}/> Dark</button>
          <button type="button" aria-pressed={draft.theme==='light'} onClick={()=>change({theme:'light'})} disabled={loading||saving}><Sun size={15}/> Light</button>
        </div></div>
        <div className="app-settings-row"><div><h3>Request and response layout</h3><p>Arrange the two editor panes.</p></div><div className="app-settings-options" role="group" aria-label="Request and response layout">
          <button type="button" aria-pressed={draft.layout==='side'} onClick={()=>change({layout:'side'})} disabled={loading||saving}><Columns2 size={15}/> Side by side</button>
          <button type="button" aria-pressed={draft.layout==='stacked'} onClick={()=>change({layout:'stacked'})} disabled={loading||saving}><PanelsTopLeft size={15}/> Stacked</button>
        </div></div>
      </section>
      <section aria-label="Requests" className="app-settings-section"><div className="app-settings-section-title"><Globe2 size={17}/><h2>Requests</h2></div>
        <div className="app-settings-row"><div><label htmlFor={title+'-timeout'}>Default request timeout</label><p>Used by new requests. Existing requests keep their own timeout.</p></div><div className="app-settings-number"><input id={title+'-timeout'} type="number" min="1" max="30" step="1" value={timeout} aria-invalid={!timeoutValid} onChange={e=>{setTimeout(e.target.value);setSaved(false)}} disabled={loading||saving}/><span>seconds</span></div></div>
        {!timeoutValid&&<p role="alert" className="app-settings-error">Enter a whole number from 1 to 30.</p>}
      </section>
      <section aria-label="Keyboard shortcuts" className="app-settings-section"><div className="app-settings-section-title"><Keyboard size={17}/><h2>Keyboard shortcuts</h2></div>
        <dl className="app-settings-shortcuts"><dt>Send request</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>Enter</kbd></dd><dt>Open runner</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>Shift</kbd> + <kbd>Enter</kbd></dd><dt>Save workspace</dt><dd><kbd>Ctrl / ⌘</kbd> + <kbd>S</kbd></dd></dl>
      </section>
      <section aria-label="Account and security" className="app-settings-section"><div className="app-settings-section-title"><ShieldCheck size={17}/><h2>Account &amp; security</h2></div>
        <div className="app-settings-row"><div><h3>{demoMode?'Offline preview':'Signed in as'}</h3><p>{demoMode?'No account connected.':'Manage your account from the avatar in the top-right corner.'}</p></div>{accountName&&<strong className="app-settings-account">{accountName}</strong>}</div>
        {!demoMode&&<div className="app-settings-row"><div><h3>Two-factor authentication</h3><p>Manage your authenticator app and recovery codes.</p></div><button className="small-button" type="button" disabled={saving} onClick={()=>setSecurityOpen(true)}>Manage 2FA</button></div>}
        {securityOpen&&<SecurityDialog close={()=>setSecurityOpen(false)}/>}
      </section>
      <section aria-label="About Endpoint" className="app-settings-section"><div className="app-settings-section-title"><Info size={17}/><h2>About Endpoint</h2></div>
        <dl className="app-settings-about"><dt>Version</dt><dd>{health?.version??version}</dd><dt>Backend</dt><dd>{status}</dd><dt>Database</dt><dd>{health?.database??'Not connected'}</dd></dl><a href="https://github.com/stephenjacobsio/endpoint" target="_blank" rel="noreferrer">Source code on GitHub ↗</a>
      </section>
    </div>
    <footer className="app-settings-footer"><button type="button" className="small-button" onClick={reset} disabled={loading||saving}>Reset defaults</button><div className="app-settings-feedback" role="status">{loading?'Loading…':saving?'Saving…':saved?<><Check size={15}/> Saved</>:error?<span className="app-settings-error">{error}</span>:dirty?'Unsaved changes':''}</div>{error&&!dirty&&<button type="button" className="small-button" onClick={onRetry} disabled={loading||saving}>Retry</button>}<button type="button" className="small-button" onClick={onClose} disabled={saving}>Close</button><button type="button" className="primary" disabled={loading||saving||!dirty||!timeoutValid} onClick={()=>void apply()}>Save changes</button></footer>
  </dialog>
}
