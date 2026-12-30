import { useEffect, useId, useRef, useState } from 'react'
import { LogOut, ShieldCheck } from 'lucide-react'
import './account-menu.css'
import { SecurityDialog } from './SecurityDialog'

interface AccountMenuProps {
  accountName: string
  onLogout?: () => void
  pending: boolean
}

export function AccountMenu({ accountName, onLogout, pending }: AccountMenuProps) {
  const [open, setOpen] = useState(false)
  const [securityOpen, setSecurityOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const logout = useRef<HTMLButtonElement>(null)

  function closeMenu(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    logout.current?.focus()
    function onOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onOutsidePointer)
    return () => document.removeEventListener('pointerdown', onOutsidePointer)
  }, [open])

  return <div className="account-menu" ref={root}
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !root.current?.contains(event.relatedTarget)) closeMenu()
    }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) { event.stopPropagation(); closeMenu(true) }
    }}>
    <button type="button" className="avatar account-trigger" title={accountName}
      aria-label={'Account menu for ' + accountName} aria-expanded={open} aria-controls={menuId}
      ref={trigger} onClick={() => setOpen(value => !value)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) }
      }}>
      {accountName.slice(0, 2).toUpperCase()}
    </button>
    {open && <div id={menuId} className="account-dropdown">
      <div className="account-details"><span>Signed in as</span><strong title={accountName}>{accountName}</strong></div>
      {onLogout && <button type="button" className="account-logout" onClick={() => { closeMenu(); setSecurityOpen(true) }}>
        <ShieldCheck size={15} aria-hidden="true" /> Two-factor authentication
      </button>}
      {onLogout && <button ref={logout} type="button" className="account-logout" disabled={pending}
        onClick={() => { closeMenu(true); onLogout() }}>
        <LogOut size={15} aria-hidden="true" /> Log out
      </button>}
    </div>}
    {securityOpen && <SecurityDialog close={() => { setSecurityOpen(false); trigger.current?.focus() }} />}
  </div>
}
