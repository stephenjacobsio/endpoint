/** The ESM contribution exports jsonDefaults at runtime; Monaco's root declaration supplies its public type. */
declare module 'monaco-editor/esm/vs/language/json/monaco.contribution.js' {
  export const jsonDefaults: typeof import('monaco-editor').json.jsonDefaults
}
