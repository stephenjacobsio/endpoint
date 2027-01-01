import { Braces, Globe2, X } from 'lucide-react'
import { useEffect } from 'react'
import type { RequestProtocol } from './request-protocol'

export function RequestProtocolDialog({onChoose,onClose}:{onChoose:(protocol:RequestProtocol)=>void;onClose:()=>void}){
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()}
    window.addEventListener('keydown',onKey)
    return()=>window.removeEventListener('keydown',onKey)
  },[onClose])
  return <div className="modal-overlay" onClick={onClose}>
    <section className="settings-modal protocol-dialog" role="dialog" aria-modal="true" aria-label="New request" onClick={e=>e.stopPropagation()}>
      <div className="modal-header"><h2>New request</h2><button className="icon-button" aria-label="Close request type chooser" onClick={onClose}><X size={19}/></button></div>
      <p className="help-text">Choose the kind of API you want to test.</p>
      <div className="protocol-choices">
        <button autoFocus className="protocol-choice" onClick={()=>onChoose('rest')}><Globe2 size={23}/><span><b>REST request</b><small>HTTP methods, headers and request bodies</small></span></button>
        <button className="protocol-choice" onClick={()=>onChoose('graphql')}><Braces size={23}/><span><b>GraphQL request</b><small>Queries, variables and schema inspection</small></span></button>
      </div>
    </section>
  </div>
}
