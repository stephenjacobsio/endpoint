import type { RestResponse } from './rest-api'
export type AssertionType='status'|'time'|'header'|'body'|'json'
export interface RequestAssertion { type:AssertionType; key:string; expected:string }
export interface AssertionResult { name:string; passed:boolean; detail:string }
export function evaluateAssertions(assertions:RequestAssertion[], response:RestResponse):AssertionResult[] {
  return assertions.map(assertion=>{
    const result=(name:string,passed:boolean,detail:string):AssertionResult=>({name,passed,detail})
    const {type,key,expected}=assertion
    if(response.error||response.statusCode===0)return result(type,false,'No successful HTTP exchange to inspect.')
    if(type==='status'){
      const value=Number(expected)
      return result('HTTP status',/^\d{3}$/.test(expected)&&value===response.statusCode,'Expected '+expected+'; got '+response.statusCode+'.')
    }
    if(type==='time'){
      const limit=Number(expected)
      return result('Response time',expected.trim()!==''&&Number.isFinite(limit)&&limit>=0&&response.elapsedMs<=limit,'Expected ≤ '+expected+' ms; got '+response.elapsedMs.toFixed(1)+' ms.')
    }
    if(type==='header'){
      const header=response.headers.find(h=>h.key.toLowerCase()===key.toLowerCase())
      return result('Header '+key,!!key.trim()&&!!header&&header.value!=='[redacted]'&&header.value.includes(expected),header?.value==='[redacted]'?'Header value is protected.':header?'Checked header value.':'Header not found.')
    }
    if(type==='body')return result('Body contains',!response.truncated&&expected.length>0&&response.body.includes(expected),response.truncated?'Response was truncated; cannot verify the entire body.':'Checked response body.')
    if(type==='json'){
      if(response.truncated)return result('JSON value',false,'Response was truncated.')
      try{
        let value:unknown=JSON.parse(response.body)
        // JSON Pointer; only own properties are traversed. No expressions or eval.
        if(key!==''&&!key.startsWith('/'))throw new Error('Expected JSON Pointer, such as /id.')
        for(const segment of key===''?[]:key.slice(1).split('/')){
          if(/~(?![01])/.test(segment))throw new Error('Invalid JSON Pointer escape.')
          const property=segment.replaceAll('~1','/').replaceAll('~0','~')
          if(value===null||typeof value!=='object'||!Object.hasOwn(value,property))throw new Error('JSON Pointer does not exist.')
          value=(value as Record<string,unknown>)[property]
        }
        const wanted=JSON.parse(expected)
        const canonical=(v:unknown):string=>v!==null&&typeof v==='object'?(Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}'):JSON.stringify(v)
        return result('JSON value '+(key||'(root)'),canonical(value)===canonical(wanted),'Compared JSON values.')
      }catch(cause){return result('JSON value '+(key||'(root)'),false,cause instanceof Error&&cause.message.startsWith('JSON Pointer')?cause.message:'Invalid response JSON, pointer or expected JSON.')}
    }
    return result('Unsupported assertion',false,'Unknown test type.')
  })
}
