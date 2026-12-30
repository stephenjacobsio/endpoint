import { version } from '../../services/version'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Braces, Eye, EyeOff, Globe2, LockKeyhole, Server, ShieldCheck, Zap } from 'lucide-react'
import App from '../../App'
import { authMutation, getAuthStatus, TwoFactorRequiredError } from './auth-api'
import type { AuthStatus } from './auth-api'
import './auth.css'
import { DocumentationButton } from '../docs/DocumentationButton'

type Connection = 'checking' | 'ready' | 'offline'

export function AuthGate() {
  const [connection, setConnection] = useState<Connection>('checking')
  const [session, setSession] = useState<AuthStatus | null>(null)
  const verified=useRef<AuthStatus|null>(null)
  const [preview, setPreview] = useState(false)
  const [registering, setRegistering] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [secondFactor, setSecondFactor] = useState("")
  const [needsFactor, setNeedsFactor] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const status = await getAuthStatus(signal)
      if (signal?.aborted) return
      verified.current=status
      setSession(status)
      setConnection('ready')
      setPreview(false)
    } catch {
      if (signal?.aborted) return
      // Keep the already-loaded local draft visible during a transient outage. The real server still enforces every API session.
      if(verified.current?.authenticated)return
      setSession(null)
      setConnection('offline')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    if (!session?.authenticated && !preview) return
    const controller = new AbortController()
    const timer = window.setInterval(() => void refresh(controller.signal), 30_000)
    const onFocus = () => void refresh(controller.signal)
    window.addEventListener('focus', onFocus)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [session?.authenticated, preview, refresh])

  useEffect(() => {
    if (!session?.authenticated && !preview) document.documentElement.dataset.theme = 'dark'
  }, [session?.authenticated, preview])

  const setup = connection === 'ready' && session?.initialized === false && !session?.registrationEnabled
  const signup = Boolean(session?.registrationEnabled && (registering || !session.initialized))
  const creating = setup || signup

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (connection !== 'ready' || pending) return
    setError('')
    const name = username.trim()
    if (creating && (name.length < 3 || name.length > 64)) {
      setError('Choose a username between 3 and 64 characters.'); return
    }
    if (creating && password.length < 12) {
      setError('Use a password with at least 12 characters.'); return
    }
    if (creating && password !== confirmation) {
      setError('Passwords do not match.'); return
    }
    setPending(true)
    try {
      await authMutation(setup ? 'setup' : signup ? 'signup' : 'login', { username: name, password, ...(!creating && needsFactor ? { secondFactor } : {}) })
      const status = await getAuthStatus()
      if (!status.authenticated) throw new Error('A session could not be verified. Please try signing in.')
      verified.current=status
      setSession(status)
      setRegistering(false)
      setPassword('')
      setConfirmation('')
      setShowPassword(false)
      setNeedsFactor(false)
      setSecondFactor('')
    } catch (cause) {
      if (cause instanceof TwoFactorRequiredError) setNeedsFactor(true)
      setSecondFactor('')
      setError(cause instanceof Error ? cause.message : 'Unable to sign in.')
    } finally {
      setPending(false)
    }
  }

  async function logout() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await authMutation('logout')
      const status = await getAuthStatus()
      if (status.authenticated) throw new Error('Sign-out could not be verified. Please try again.')
      verified.current=status
      setSession(status)
      setRegistering(false)
      setPassword('')
      setNeedsFactor(false)
      setSecondFactor('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign out.')
    } finally {
      setPending(false)
    }
  }

  function retry() {
    setError('')
    setConnection('checking')
    setPreview(false)
    void refresh()
  }

  if (connection === 'ready' && session?.authenticated) {
    return <App key={session.username} publicDemo={session.publicDemo} accountName={session.username} onExit={logout} exitPending={pending} exitError={error} />
  }
  if (connection === 'offline' && preview) {
    return <App demoMode onExit={() => setPreview(false)} />
  }

  return <main className="auth-page">
    <section className="auth-story" aria-label="Endpoint overview">
      <div className="auth-brand"><span className="brand-icon"><Zap size={26} fill="currentColor" /></span><span>endpoint<span className="brand-period">.</span></span></div>
      <div className="auth-story-main">
        <span className="auth-kicker"><span className="tiny-dot" /> DEVELOPER WORKSPACE</span>
        <h1>Build, test, explore.<br /><span>On your terms.</span></h1>
        <p>A self-hosted workspace for REST APIs and Model Context Protocol servers. Your tools, your server, your data.</p>
        <div className="auth-feature"><div><Globe2 size={20} /></div><span><b>REST workspace</b><small>Draft requests and explore responses.</small></span></div>
        <div className="auth-feature"><div><Braces size={20} /></div><span><b>MCP workspace</b><small>Explore the foundation for model-connected tools.</small></span></div>
        <div className="auth-feature"><div><ShieldCheck size={20} /></div><span><b>Local by design</b><small>Private workspaces with optional registration.</small></span></div>
      </div>
      <div className="auth-story-foot"><Server size={15} /> SELF-HOSTED <span /> MILESTONE 5</div>
    </section>
    <section className="auth-main" aria-label="Account access">
      <div className="auth-form-wrap">
        <span className="auth-lock"><LockKeyhole size={24} /></span>
        {connection === 'checking' ? <>
          <h2>Connecting to Endpoint</h2><p className="auth-description">Checking your local authentication service.</p>
          <div className="auth-progress" role="status"><span className="auth-spinner" /> Establishing connection…</div>
        </> : connection === 'offline' ? <>
          <h2>Backend unavailable</h2><p className="auth-description">The local server isn't reachable, so account setup and sign-in cannot be verified yet.</p>
          <div className="auth-alert" role="status"><Server size={19}/><span><b>No active connection</b><small>Start the local backend and PostgreSQL to manage your owner account. This preview never creates a session.</small></span></div>
          <button className="auth-primary" onClick={retry}>Retry connection <ArrowRight size={18}/></button>
          <button className="auth-secondary" onClick={() => setPreview(true)}>Explore UI preview <ArrowRight size={16}/></button>
          <p className="auth-fineprint">Preview is an empty workspace with execution disabled. No sign-in, secrets, persistence, or API execution.</p>
        </> : <>
          <h2>{setup ? 'Create your owner account' : signup ? 'Create your account' : 'Welcome back'}</h2>
          <p className="auth-description">{setup ? 'Set up the first owner for this Endpoint installation.' : signup ? 'Create your own private workspace.' : 'Sign in to access your developer workspace.'}</p>
          <form className="auth-form" onSubmit={submit}>
            <label htmlFor="account-username">Username</label>
            <input id="account-username" value={username} onChange={e => { setUsername(e.target.value); setNeedsFactor(false); setSecondFactor("") }} autoComplete="username" required maxLength={64} placeholder="Your username" disabled={pending} />
            <label htmlFor="account-password">Password</label>
            <div className="password-field"><input id="account-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => { setPassword(e.target.value); setNeedsFactor(false); setSecondFactor("") }} autoComplete={creating ? 'new-password' : 'current-password'} required maxLength={128} placeholder={creating ? 'At least 12 characters' : 'Your password'} disabled={pending}/><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div>
            {creating && <><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" type="password" value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" required maxLength={128} placeholder="Repeat your password" disabled={pending}/></>}
            {!creating && needsFactor && <><label htmlFor="second-factor">Authenticator or recovery code</label>
              <input id="second-factor" value={secondFactor} onChange={e => setSecondFactor(e.target.value)} autoComplete="one-time-code" maxLength={64} required placeholder="6-digit code or recovery code" disabled={pending} autoFocus />
              <small className="auth-fineprint">Use a new authenticator code, or one of the recovery codes you saved.</small></>}
            {error && <div role="alert" className="auth-error">{error}</div>}
            <button className="auth-primary" type="submit" disabled={pending}>{pending ? 'Please wait…' : setup ? 'Create owner account' : signup ? 'Sign up' : 'Sign in'}{pending ? <span className="auth-spinner" /> : <ArrowRight size={18}/>}</button>
          </form>
          {session?.registrationEnabled && session.initialized && <button className="auth-secondary" type="button" onClick={() => { setRegistering(value => !value); setError(''); setPassword(''); setConfirmation(''); setNeedsFactor(false); setSecondFactor('') }}>{signup ? 'Already have an account? Sign in' : 'New to Endpoint? Sign up'}</button>}
          {session?.publicDemo && <p className="auth-fineprint" role="note">Public demo: use a throwaway username/password. REST requests go to JSONPlaceholder (mutations are not stored upstream); MCP connections are disabled on the public site. Do not enter confidential data.</p>}
          <p className="auth-fineprint"><ShieldCheck size={15}/>{setup ? 'There is no default password. Additional registration is disabled.' : 'Authentication is managed by the server.'}</p>
        </>}
        <DocumentationButton className="auth-docs-trigger" publicDemo={session?.publicDemo} />
      </div>
      <div className="auth-footer"><span className="status-dot violet"/> Endpoint v{version} <span>Self-hosted • Private by design</span></div>
    </section>
  </main>
}
