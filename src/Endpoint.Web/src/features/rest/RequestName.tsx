import { useEffect, useRef, useState } from 'react'
import { Check, Pencil, X } from 'lucide-react'

export function RequestName({name, editing, onEdit, onSave, onCancel}:{
  name:string; editing:boolean; onEdit:()=>void; onSave:(name:string)=>void; onCancel:()=>void
}) {
  const [value,setValue]=useState(name)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(editing){setValue(name);input.current?.focus();input.current?.select()}
  },[editing,name])
  function save(){const next=value.trim();if(next)onSave(next);else onCancel()}
  return editing?<form className="request-name-editor" onSubmit={e=>{e.preventDefault();save()}}>
    <input ref={input} aria-label="Request name" value={value} maxLength={100} onChange={e=>setValue(e.target.value)}
      onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onCancel()}}}/>
    <button className="icon-button" type="submit" aria-label="Save request name"><Check size={15}/></button>
    <button className="icon-button" type="button" onClick={onCancel} aria-label="Cancel rename"><X size={15}/></button>
  </form>:<button type="button" className="request-name-button" aria-label="Rename request" title="Rename request" onClick={onEdit}><span>{name}</span><Pencil size={13}/></button>
}
