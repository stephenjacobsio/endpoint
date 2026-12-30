import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ShieldCheck, X } from 'lucide-react'
import { mfaRequest } from './auth-api'
import './security-dialog.css'

type MfaStatus = { enabled: boolean; recoveryCodesRemaining: number }
type Enrollment = { secret: string; enrollment: string; uri: string }

export function SecurityDialog({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<MfaStatus | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [setup, setSetup] = useState<Enrollment | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    dialog.current?.showModal()
    let active = true
    mfaRequest<MfaStatus>('status').then(value => { if (active) setStatus(value) })
      .catch(cause => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !status) return
    setError('')
    setBusy(true)
    try {
      if (status.enabled) {
        await mfaRequest('disable', { password, code })
        setStatus({ enabled: false, recoveryCodesRemaining: 0 })
        setPassword('')
        setCode('')
      } else if (setup) {
        const result = await mfaRequest<{ enabled: boolean; recoveryCodes: string[] }>('enable', { password, code, enrollment: setup.enrollment })
        setStatus({ enabled: true, recoveryCodesRemaining: result.recoveryCodes.length })
        setCodes(result.recoveryCodes)
        setSetup(null)
        setPassword('')
        setCode('')
      } else {
        setSetup(await mfaRequest<Enrollment>('setup', { password }))
        setPassword('')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update security settings.')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const canClose = !busy && (!codes.length || saved)
  function maybeClose() { if (canClose) close() }

  return <dialog className="security-dialog" ref={dialog} aria-labelledby="security-title"
    onCancel={event => { event.preventDefault(); maybeClose() }}>
    <header className="security-header">
      <ShieldCheck size={22} aria-hidden="true" />
      <div><h2 id="security-title">Two-factor authentication</h2><span>Protect your account with an authenticator app.</span></div>
      <button className="security-close" type="button" onClick={maybeClose} disabled={!canClose} aria-label="Close security settings"><X size={20}/></button>
    </header>
    {codes.length > 0 ? <section className="security-body">
      <div className="security-status good">Two-factor authentication enabled</div>
      <p>Save these recovery codes somewhere secure before closing. Each code can be used only once in place of your authenticator. They will not be shown again.</p>
      <div className="security-codes">{codes.map(value => <code key={value}>{value}</code>)}</div>
      <button type="button" className="auth-secondary" onClick={() => void navigator.clipboard.writeText(codes.join('\n')).catch(() => setError('Copy unavailable. Select and copy the codes manually.'))}>Copy recovery codes</button>
      <label className="security-confirm"><input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} /> I have saved my recovery codes.</label>
      <button type="button" className="auth-primary" disabled={!saved} onClick={close}>Done</button>
      {error && <div role="alert" className="auth-error">{error}</div>}
    </section> : <section className="security-body">
      {!status ? <p>{error || 'Checking your security settings…'}</p> : <>
        <div className={'security-status' + (status.enabled ? ' good' : '')}>{status.enabled ? 'Enabled' : 'Not enabled'}</div>
        {status.enabled ? <p>{status.recoveryCodesRemaining} unused recovery codes remain. To turn off this protection, confirm your password and enter an unused authenticator or recovery code. Other sessions will be signed out.</p>
        : setup ? <><p>In an authenticator app, choose to add an account manually. Use the following setup key, with a time-based code (6 digits, 30 seconds).</p>
          <code className="security-secret">{setup.secret}</code>
          <p>Confirm using a new code from your authenticator. Setup expires in 10 minutes. Other sessions will be signed out.</p></>
        : <p>When enabled, each sign-in requires your password and an authenticator or one-time recovery code. No subscription or external authentication service is needed.</p>}
        <form onSubmit={submit} className="auth-form">
          <label htmlFor="security-password">Current password</label>
          <input id="security-password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} />
          {(status.enabled || setup) && <><label htmlFor="security-code">{status.enabled ? 'Authenticator or recovery code' : 'Authenticator code'}</label>
          <input id="security-code" autoComplete="one-time-code" value={code} maxLength={64} onChange={e => setCode(e.target.value)} required disabled={busy} /></>}
          {error && <div role="alert" className="auth-error">{error}</div>}
          <button type="submit" className="auth-primary" disabled={busy}>{busy ? 'Please wait…' : status.enabled ? 'Disable two-factor authentication' : setup ? 'Confirm and enable' : 'Set up two-factor authentication'}</button>
          {setup && <button type="button" className="auth-secondary" disabled={busy} onClick={() => { setSetup(null); setPassword(''); setCode(''); setError('') }}>Start over</button>}
        </form>
      </>}
    </section>}
  </dialog>
}
