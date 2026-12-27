import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
function highlighted(line: string) {
  return line.split(/("(?:[^"\\]|\\.)*"(?=\s*:)|"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b|\b\d+(?:\.\d+)?\b)/g).map((part,i)=>{
    const isKey=part.startsWith('"') && /^\s*:/.test(line.substring(line.indexOf(part)+part.length))
    const token=isKey?'key':part.startsWith('"')?'string':/^(true|false|null)$/.test(part)?'bool':/^\d/.test(part)?'number':'plain'
    return <span key={i} className={'syntax-'+token}>{part}</span>
  })
}
export function CodePanel({code, highlight=true}:{code:string;highlight?:boolean}) {
  const [copied,setCopied]=useState(false)
  const copy=async()=>{try{await navigator.clipboard.writeText(code);setCopied(true);setTimeout(()=>setCopied(false),1200)}catch{setCopied(false)}}
  return <div className="code-panel">
    <div className="code-actions"><button aria-label="Copy code" title="Copy code" className="icon-button" onClick={()=>void copy()}>{copied?<Check size={15}/>:<Copy size={15}/>}</button></div>
    {code.split('\n').map((line,i)=><div className="code-line" key={i}><span className="line-number">{i+1}</span><code>{highlight?highlighted(line):line}</code></div>)}
  </div>
}
