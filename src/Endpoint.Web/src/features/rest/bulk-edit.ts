import type { KeyValue } from './rest-api'

/** Exact, non-executing text format. Lines beginning "# " are disabled. */
export function serializeKeyValues(rows:KeyValue[]):string {
  if(rows.some(r=>/[\r\n]/.test(r.key+r.value)||r.key.includes(':')||r.key.startsWith('# ')))
    throw new Error('Some fields cannot be represented safely in bulk mode. Edit these in the table.')
  return rows.filter(r=>r.key.trim()||r.value).map(r=>(r.enabled?'':'# ')+r.key+': '+r.value).join('\n')
}
export function parseKeyValues(input:string):KeyValue[] {
  const rows:KeyValue[]=[]
  for(const [index,line] of input.split(/\r?\n/).entries()){
    if(!line.trim())continue
    const enabled=!line.startsWith('# ')
    const text=enabled?line:line.slice(2)
    const separator=text.indexOf(':')
    if(separator<1)throw new Error('Line '+(index+1)+': use key: value.')
    const key=text.slice(0,separator)
    let value=text.slice(separator+1)
    if(value.startsWith(' '))value=value.slice(1)
    if(!key.trim()||key.length>128||value.length>4096)throw new Error('Line '+(index+1)+': invalid key or value length.')
    rows.push({key,value,enabled})
    if(rows.length>50)throw new Error('Use at most 50 fields.')
  }
  return rows
}
