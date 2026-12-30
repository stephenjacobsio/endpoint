import type { RestRequest } from './rest-api'
export type CodeLanguage='curl'|'javascript'|'csharp'|'python'

const quoteShell=(value:string)=>"'"+value.replaceAll("'","'\\''")+"'"
const literal=(value:string)=>JSON.stringify(value)
const safeHeaders=new Set(['accept','content-type','accept-language','cache-control'])

export function codeRequest(request:RestRequest,includeValues:boolean):RestRequest {
  if(includeValues)return request
  const url=new URL(request.url)
  // Arbitrary path segments and query values can themselves contain credentials.
  // Origin-only output is intentionally a template, not a runnable copy.
  const template=url.origin+(url.pathname==='/'?'/' : '/REPLACE_PATH')+(url.search?'?REPLACE_QUERY=REPLACE_VALUE':'')
  return {...request,url:template,headers:request.headers.filter(h=>h.enabled).map(h=>({...h,value:safeHeaders.has(h.key.toLowerCase())?h.value:'REPLACE_VALUE'})),body:request.body===null?null:'REPLACE_BODY'}
}
export function generateRequestCode(request:RestRequest,language:CodeLanguage):string {
  const headers=request.headers.filter(h=>h.enabled)
  if(language==='curl'){
    const parts=['curl --request '+request.method, '--url '+quoteShell(request.url), '--max-time '+request.timeoutSeconds]
    for(const header of headers)parts.push('--header '+quoteShell(header.key+': '+header.value))
    if(request.body!==null)parts.push('--data-raw '+quoteShell(request.body))
    return parts.join(' \\\n  ')
  }
  if(language==='javascript'){
    const options={method:request.method,headers:headers.map(h=>[h.key,h.value]),...(request.body===null?{}:{body:request.body})}
    const opt=JSON.stringify(options,null,2)
    return 'const response = await fetch('+literal(request.url)+', {\n'+opt.slice(2,-2)+',\n  redirect: "manual",\n  signal: AbortSignal.timeout('+request.timeoutSeconds*1000+')\n});\nconsole.log(response.status, await response.text());'
  }
  if(language==='python'){
    const pairs=headers.map(h=>'    '+literal(h.key)+': '+literal(h.value)).join(',\n')
    // Python requests uses a mapping for headers, so duplicate keys cannot be preserved.
    return 'import requests\n\nresponse = requests.request(\n    '+literal(request.method)+', '+literal(request.url)+',\n    headers={\n'+pairs+'\n    },\n'+(request.body===null?'':'    data='+literal(request.body)+',\n')+'    timeout='+request.timeoutSeconds+', allow_redirects=False\n)\nprint(response.status_code, response.text)'
  }
  const lines=['using System.Net.Http;', 'using System.Text;', '', 'using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });','client.Timeout = TimeSpan.FromSeconds('+request.timeoutSeconds+');','using var request = new HttpRequestMessage(new HttpMethod('+literal(request.method)+'), '+literal(request.url)+');']
  if(request.body!==null)lines.push('request.Content = new ByteArrayContent(Encoding.UTF8.GetBytes('+literal(request.body)+'));')
  for(const h of headers){
    if(h.key.toLowerCase().startsWith('content-')&&request.body!==null)lines.push('request.Content!.Headers.TryAddWithoutValidation('+literal(h.key)+', '+literal(h.value)+');')
    else lines.push('request.Headers.TryAddWithoutValidation('+literal(h.key)+', '+literal(h.value)+');')
  }
  lines.push('using var response = await client.SendAsync(request);', 'Console.WriteLine((int)response.StatusCode);', 'Console.WriteLine(await response.Content.ReadAsStringAsync());')
  return lines.join('\n')
}
