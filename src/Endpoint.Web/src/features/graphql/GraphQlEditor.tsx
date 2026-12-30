import { Database } from 'lucide-react'
import { readGraphQlDraft, writeGraphQlDraft } from './graphql-request'
import type { GraphQlDraft } from './graphql-request'
import type { Theme } from '../../types/workspace'
import { LazyEditor } from '../rest/LazyEditor'
import './graphql.css'

export function GraphQlEditor({body,onChange,theme,onIntrospect,disabled,publicDemo}: {
  body?:string|null; onChange:(value:string)=>void; theme:Theme; onIntrospect:()=>void; disabled:boolean; publicDemo:boolean
}) {
  const draft=readGraphQlDraft(body)
  const change=(changes:Partial<GraphQlDraft>)=>onChange(writeGraphQlDraft({...draft,...changes}))
  return <div className="graphql-editor">
    <div className="graphql-toolbar"><b>GraphQL operation</b><button className="small-button" type="button" disabled={disabled||publicDemo} onClick={onIntrospect}><Database size={13}/> Inspect schema</button></div>
    {publicDemo && <p className="help-text">GraphQL configuration can be saved here. Live GraphQL needs a self-hosted instance and an authorized destination.</p>}
    <div className="graphql-query"><LazyEditor value={draft.query} language="graphql" theme={theme} label="GraphQL query" onChange={query=>change({query})}/></div>
    <label className="graphql-label">Operation name <span>optional</span><input aria-label="GraphQL operation name" value={draft.operationName} onChange={e=>change({operationName:e.target.value})}/></label>
    <label className="graphql-label">GraphQL variables <span>JSON object</span></label>
    <div className="graphql-variables"><LazyEditor value={draft.variables} language="json" theme={theme} label="GraphQL variables" onChange={variables=>change({variables})}/></div>
    <p className="help-text">Send executes queries and mutations via HTTP POST. Use the Headers or Auth tab for credentials. Inspect schema sends a separate introspection query to the same URL, with the same headers; its actual response appears on the right. Subscriptions and automatic schema completion are not supported.</p>
  </div>
}
