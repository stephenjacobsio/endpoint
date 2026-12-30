/** Workspace variables are deliberately in-memory only and are never fetched remotely. */
export interface EnvironmentVariable { name: string; value: string }
const variableToken = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/g
const maxExpansionBytes = 256 * 1024
const byteLength = (value: string) => new TextEncoder().encode(value).length
export const MAX_ENVIRONMENT_VARIABLES = 65
// Only for environments loaded from an older backend; explicit variables win.
export function environmentRows(legacyBaseUrl?: string | null, rows: EnvironmentVariable[] = []): EnvironmentVariable[] {
  if (legacyBaseUrl == null || rows.some(row => row.name.trim() === 'baseUrl')) return rows
  return [...rows, {name:'baseUrl', value:legacyBaseUrl.trim()}]
}
export function buildEnvironment(rows: EnvironmentVariable[] = []): Record<string, string> {
  if (rows.length > MAX_ENVIRONMENT_VARIABLES) throw new Error('An environment can contain at most 65 variables.')
  const variables = Object.create(null) as Record<string, string>
  for (const row of rows) {
    const name = row.name.trim()
    if (!name) continue
    if (name.length > 128 || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name)) throw new Error('Invalid environment variable name.')
    if (row.value.length > 32768 || byteLength(row.value) > 32768) throw new Error('Environment variable value exceeds 32 KiB.')
    if (Object.hasOwn(variables, name)) throw new Error('Duplicate environment variable: ' + name)
    variables[name] = row.value
  }
  return variables
}

export function resolveTemplate(input: string, variables: Record<string, string>): string {
  const active = new Set<string>()
  const memo = new Map<string, string>()
  const expand = (text: string, depth: number): string => {
    if (depth > 12) throw new Error('Environment variable expansion is too deeply nested.')
    if (text.length > maxExpansionBytes || byteLength(text) > maxExpansionBytes) throw new Error('Expanded environment value is too large.')
    const parts:string[] = []
    let cursor = 0
    let size = 0
    const append=(part:string)=>{
      if (part.length > maxExpansionBytes) throw new Error('Expanded environment value is too large.')
      size += byteLength(part)
      if (size > maxExpansionBytes) throw new Error('Expanded environment value is too large.')
      parts.push(part)
    }
    for (const match of text.matchAll(variableToken)) {
      append(text.slice(cursor, match.index))
      const name=match[1]
      if (!Object.hasOwn(variables, name)) throw new Error('Unresolved environment variable: ' + name)
      if (active.has(name)) throw new Error('Circular environment variable: ' + name)
      let value=memo.get(name)
      if (value===undefined) {
        active.add(name)
        try { value=expand(variables[name],depth+1); memo.set(name,value) } finally { active.delete(name) }
      }
      append(value)
      cursor=match.index+match[0].length
    }
    append(text.slice(cursor))
    const result=parts.join('')
    if (result.includes('{{')) throw new Error('Invalid or unresolved environment variable.')
    return result
  }
  return expand(input,0)
}
