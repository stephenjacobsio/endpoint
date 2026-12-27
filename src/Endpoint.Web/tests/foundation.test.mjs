import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
test('execution controls are intentionally disabled in the foundation',async()=>{
  const source=await readFile(new URL('../src/App.tsx',import.meta.url),'utf8')
  assert.match(source,/className="send-button" disabled title="HTTP execution/)
  assert.match(source,/className="send-button" disabled title="MCP SDK/)
  assert.match(source,/Sample data only. No HTTP request has been sent/)
})
test('health client checks real API and rejects HTML fallback',async()=>{
  const source=await readFile(new URL('../src/services/api.ts',import.meta.url),'utf8')
  assert.match(source,/fetch\('\/api\/health'/)
  assert.match(source,/application\/json/)
})
