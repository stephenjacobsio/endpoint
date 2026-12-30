import { useEffect, useRef, useState } from 'react'
import { Braces, Check, CircleAlert, Copy, Search } from 'lucide-react'
import './monaco-environment'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { jsonDefaults } from 'monaco-editor/esm/vs/language/json/monaco.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/xml/xml.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/html/html.contribution.js'
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js'
import 'monaco-editor/esm/vs/editor/contrib/format/browser/formatActions.js'
import type { Theme } from '../../types/workspace'

monaco.editor.defineTheme('endpoint-dark',{base:'vs-dark',inherit:true,rules:[],colors:{
  'editor.background':'#111622','editor.foreground':'#DCE1EE','editorLineNumber.foreground':'#65728C',
  'editorLineNumber.activeForeground':'#B1BBD1','editorGutter.background':'#111622',
  'editor.lineHighlightBackground':'#171D2B','editor.selectionBackground':'#3C3869',
}})
monaco.editor.defineTheme('endpoint-light',{base:'vs',inherit:true,rules:[],colors:{
  'editor.background':'#F8F9FC','editor.foreground':'#313A50','editorLineNumber.foreground':'#596780',
  'editorLineNumber.activeForeground':'#182136','editorGutter.background':'#F8F9FC',
  'editor.lineHighlightBackground':'#ECF0F7','editor.selectionBackground':'#E1DBFF',
}})
const editorTheme=(theme:Theme)=>theme==='dark'?'endpoint-dark':'endpoint-light'
export type EditorLanguage = 'json' | 'plaintext' | 'xml' | 'html' | 'graphql'
monaco.languages.register({id:'graphql'})
monaco.languages.setMonarchTokensProvider('graphql', {
  tokenizer:{root:[
    [/#.*$/, 'comment'],
    [/\b(query|mutation|subscription|fragment|on|schema|type|input|enum|interface|union|scalar|directive|extend)\b/, 'keyword'],
    [/\b(true|false|null)\b/, 'constant'],
    [/\$[_A-Za-z][_0-9A-Za-z]*/, 'variable'],
    [/@[_A-Za-z][_0-9A-Za-z]*/, 'annotation'],
    [/"(?:[^"\\]|\\.)*"/, 'string'],
    [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
    [/[{}()[\]:!|=,]/, 'delimiter'],
  ]},
})
export interface MonacoTextProps {
  value:string; language:EditorLanguage; theme:Theme; label:string
  readOnly?:boolean; onChange?:(value:string)=>void
}
jsonDefaults.setDiagnosticsOptions({
  validate:true, enableSchemaRequest:false, schemas:[], allowComments:false,
  trailingCommas:'error', comments:'error',
})

export default function MonacoTextEditor({value,language,theme,label,readOnly=false,onChange}:MonacoTextProps) {
  const container=useRef<HTMLDivElement>(null)
  const instance=useRef<monaco.editor.IStandaloneCodeEditor|null>(null)
  const model=useRef<monaco.editor.ITextModel|null>(null)
  const latest=useRef({value,language,theme,readOnly,onChange})
  latest.current={value,language,theme,readOnly,onChange}
  const [diagnostics,setDiagnostics]=useState<monaco.editor.IMarker[]>([])
  const [copied,setCopied]=useState(false)
  const [copyError,setCopyError]=useState(false)
  const [formatError,setFormatError]=useState(false)
  useEffect(()=>{
    if(!container.current)return
    const original=latest.current
    const currentModel=monaco.editor.createModel(original.value,original.language)
    const editor=monaco.editor.create(container.current,{
      model:currentModel, theme:editorTheme(original.theme),
      ariaLabel:label, readOnly:original.readOnly, automaticLayout:false,
      minimap:{enabled:false}, fontSize:12, lineHeight:19,
      lineNumbers:'on', glyphMargin:!original.readOnly, folding:true,
      scrollBeyondLastLine:false, wordWrap:'on', renderWhitespace:'selection',
      renderValidationDecorations:original.readOnly?'off':'on',
      padding:{top:9,bottom:9}, tabSize:2,
      overviewRulerLanes:0, contextmenu:true,
      quickSuggestions:!original.readOnly, suggestOnTriggerCharacters:!original.readOnly,
      links:false,
    })
    instance.current=editor;model.current=currentModel
    const surface = container.current
    let layoutFrame = 0
    const layoutEditor = () => {
      window.cancelAnimationFrame(layoutFrame)
      layoutFrame = window.requestAnimationFrame(() => {
        const { clientWidth: width, clientHeight: height } = surface
        if (width > 0 && height > 0) editor.layout({ width, height })
      })
    }
    const resizeObserver = new ResizeObserver(layoutEditor)
    resizeObserver.observe(surface)
    layoutEditor()
    const changes=currentModel.onDidChangeContent(()=>latest.current.onChange?.(currentModel.getValue()))
    const markers=monaco.editor.onDidChangeMarkers(resources=>{
      if(resources.some(uri=>uri.toString()===currentModel.uri.toString()))
        setDiagnostics(monaco.editor.getModelMarkers({resource:currentModel.uri}))
    })
    return ()=>{
      resizeObserver.disconnect()
      window.cancelAnimationFrame(layoutFrame)
      changes.dispose();markers.dispose();editor.dispose();currentModel.dispose()
      instance.current=null;model.current=null
    }
  },[label])
  useEffect(()=>{const m=model.current;if(m&&m.getValue()!==value)m.setValue(value)},[value])
  useEffect(()=>{setDiagnostics([]);setFormatError(false);if(model.current)monaco.editor.setModelLanguage(model.current,language)},[language])
  useEffect(()=>{monaco.editor.setTheme(editorTheme(theme))},[theme])
  useEffect(()=>{instance.current?.updateOptions({readOnly,renderValidationDecorations:readOnly?'off':'on'})},[readOnly])
  const errors=diagnostics.filter(m=>m.severity===monaco.MarkerSeverity.Error)
  async function copy(){try{await navigator.clipboard.writeText(value);setCopied(true);setCopyError(false);window.setTimeout(()=>setCopied(false),1300)}catch{setCopyError(true)}}
  function format(){try{
    const m=model.current;if(!m)return
    const formatted=JSON.stringify(JSON.parse(m.getValue()),null,2)
    m.pushEditOperations([],[{range:m.getFullModelRange(),text:formatted}],()=>null)
    setFormatError(false)
  }catch{setFormatError(true)}}
  return <div className={'monaco-editor-shell '+(readOnly?'read-only':'editable')}>
    <div className="endpoint-editor-toolbar"><span>{language==='plaintext'?'TEXT':language.toUpperCase()}</span>
      {!readOnly&&language==='json'&&<button className="small-button" title="Format JSON" onClick={format}><Braces size={13}/> Format</button>}
      <button className="icon-button" title="Find in editor" aria-label="Find in editor" onClick={()=>{instance.current?.focus();instance.current?.trigger('endpoint','actions.find',null)}}><Search size={14}/></button>
      <button className="icon-button" title={copyError?'Copy unavailable':'Copy editor content'} aria-label="Copy editor content" onClick={()=>void copy()}>{copied?<Check size={15}/>:<Copy size={15}/>}</button>
    </div>
    <div className="monaco-surface" ref={container}/>
    {!readOnly&&language==='json'&&<div className={'monaco-diagnostics '+(errors.length||formatError?'has-errors':'')} aria-live="polite">
      {errors.length||formatError?<><CircleAlert size={13}/><span>{formatError?'Invalid JSON: cannot format.':`${errors.length} JSON issue${errors.length===1?'':'s'} · Line ${errors[0].startLineNumber}: ${errors[0].message}`}</span></>:<><Check size={13}/> No JSON errors reported</>}
    </div>}
  </div>
}
