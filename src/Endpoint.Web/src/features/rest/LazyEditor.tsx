import { Component, lazy, Suspense } from 'react'
import type { ReactNode } from 'react'
import type { MonacoTextProps } from './MonacoTextEditor'

const MonacoTextEditor=lazy(()=>import('./MonacoTextEditor'))
class EditorBoundary extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?this.props.fallback:this.props.children}
}
export function LazyEditor(props:MonacoTextProps){
  const fallback=<div className="editor-fallback"><p className="help-text">Advanced editor loading or unavailable. Text editor remains available.</p><textarea className="json-editor" value={props.value} aria-label={props.label} readOnly={props.readOnly} onChange={e=>props.onChange?.(e.target.value)}/></div>
  return <EditorBoundary fallback={fallback}><Suspense fallback={fallback}><MonacoTextEditor {...props}/></Suspense></EditorBoundary>
}
