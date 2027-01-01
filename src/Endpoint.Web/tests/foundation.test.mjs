import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
test('REST and GraphQL execution require a real authenticated backend',async()=>{
  const source=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8')
  assert.match(source,/canExecute=!demoMode&&healthy/)
  assert.match(source,/disabled=\{!canExecute&&!execution\?\.pending\}/)
  assert.match(source,/publicDemo&&draft.language==='graphql'/)
  assert.doesNotMatch(source,/GraphQL execution requires self-hosting Endpoint/)
  assert.doesNotMatch(source,/McpWorkspace|MCP workspace|MCP SERVERS/)
  assert.match(source,/REST \+ GraphQL/)
  assert.match(source,/GraphQlEditor/)
  const viewer=await readFile(new URL('../src/features/rest/ResponseViewer.tsx',import.meta.url),'utf8')
  assert.doesNotMatch(viewer,/exampleResponse|Illustrative response|coffee-card/)
  assert.match(viewer,/No response yet/)
})
test('health client checks real API and rejects HTML fallback',async()=>{
  const source=await readFile(new URL('../src/services/api.ts',import.meta.url),'utf8')
  assert.match(source,/fetch\('\/api\/health'/)
  assert.match(source,/application\/json/)
})

test('Monaco wrapper uses distinct toolbar styling and measures the editor surface',async()=>{
  const component=await readFile(new URL('../src/features/rest/MonacoTextEditor.tsx',import.meta.url),'utf8')
  const css=await readFile(new URL('../src/features/rest/rest.css',import.meta.url),'utf8')
  assert.match(component,/className="endpoint-editor-toolbar"/)
  assert.doesNotMatch(component,/className="monaco-toolbar"/)
  assert.match(css,/\.endpoint-editor-toolbar\{flex:0 0 auto;/)
  assert.match(css,/\.monaco-surface\{flex:1 1 0;min-height:0;/)
  assert.match(component,/new ResizeObserver\(layoutEditor\)/)
  assert.match(component,/resizeObserver\.disconnect\(\)/)
})
