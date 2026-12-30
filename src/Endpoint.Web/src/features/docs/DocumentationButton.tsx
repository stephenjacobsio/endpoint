import { useId, useRef, useState } from 'react'
import { BookOpen, X } from 'lucide-react'
import { getDocumentationSections } from './documentation-content'
import './documentation.css'

export function DocumentationButton({ className = '', publicDemo = false }: { className?: string; publicDemo?: boolean }) {
  const documentationSections = getDocumentationSections(publicDemo)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const [selectedId, setSelectedId] = useState(documentationSections[0].id)
  const section = documentationSections.find(item => item.id === selectedId) ?? documentationSections[0]

  function openDocs() {
    dialog.current?.showModal()
  }

  function closeDocs() {
    dialog.current?.close()
  }

  return <>
    <button ref={trigger} type="button" className={'docs-trigger ' + className} onClick={openDocs}
      aria-haspopup="dialog" title="Endpoint documentation">
      <BookOpen size={16} aria-hidden="true" /> Docs
    </button>
    <dialog ref={dialog} className="docs-dialog" aria-labelledby={titleId}
      onClose={() => trigger.current?.focus()}>
      <header className="docs-header">
        <div className="docs-brand-icon"><BookOpen size={21} aria-hidden="true" /></div>
        <div>
          <span className="docs-kicker">ENDPOINT / GUIDE</span>
          <h1 id={titleId}>Documentation</h1>
        </div>
        <button type="button" className="icon-button docs-close" aria-label="Close documentation" onClick={closeDocs} autoFocus>
          <X size={22} />
        </button>
      </header>
      <div className="docs-layout">
        <nav className="docs-nav" aria-label="Documentation sections">
          <p>ON THIS GUIDE</p>
          {documentationSections.map(item => <button key={item.id} type="button"
            aria-current={item.id === selectedId ? 'page' : undefined}
            onClick={() => setSelectedId(item.id)}>
            <item.icon size={17} aria-hidden="true" /> {item.title}
          </button>)}
          <div className="docs-nav-note">Built for your APIs.<br />Self-hosted by design.</div>
        </nav>
        <article className="docs-article" key={selectedId} aria-label={section.title} tabIndex={0}>
          <span className="docs-kicker">{section.label}</span>
          <h2>{section.title}</h2>
          <p className="docs-intro">{section.description}</p>
          {section.content}
        </article>
      </div>
      <footer className="docs-footer"><span><span className="tiny-dot" /> Endpoint user guide</span>
        <a href="https://github.com/stephenjacobsio/endpoint" target="_blank" rel="noreferrer">View source on GitHub ↗</a>
      </footer>
    </dialog>
  </>
}
