import type { RestRequest,RestResponse } from './rest-api'
import type { RequestAssertion,AssertionResult } from './assertions'
export interface CollectionRunItem {id:string; name:string; method:string; request?:RestRequest; error?:string; assertions:RequestAssertion[]}
export interface CollectionRunResult {item:CollectionRunItem; response?:RestResponse; error?:string; tests:AssertionResult[]}
/** Delay is cancellable and does not overlap the previous request. */
export function runDelay(ms:number, signal:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Cancelled','AbortError'));return}
    const end=()=>{signal.removeEventListener('abort',abort);resolve()}
    const timer=setTimeout(end,ms)
    const abort=()=>{clearTimeout(timer);reject(new DOMException('Cancelled','AbortError'))}
    signal.addEventListener('abort',abort,{once:true})
  })
}
export function orderedSelection(items:CollectionRunItem[],selected:Set<string>){
  return items.filter(item=>selected.has(item.id))
}
