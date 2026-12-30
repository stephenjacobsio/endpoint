import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/features/rest/templates.ts',import.meta.url),'utf8')
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}})
const {buildEnvironment,environmentRows,resolveTemplate}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'))
test('resolves selected environment variables including nested references and whitespace',()=>{
  const env=buildEnvironment([{name:'baseUrl',value:'https://example.test'},{name:'shop',value:'CafeLatte'},{name:'path',value:'{{baseUrl}}/shops/{{shop}}'}])
  assert.equal(resolveTemplate('{{ path }}',env),'https://example.test/shops/CafeLatte')
  assert.equal(resolveTemplate('{"name":"{{shop}}"}',env),'{"name":"CafeLatte"}')
  assert.equal(resolveTemplate('{{shop}}/{{shop}}',env),'CafeLatte/CafeLatte')
})
test('unresolved and circular variables, invalid keys and duplicate names fail clearly',()=>{
  assert.throws(()=>resolveTemplate('{{missing}}',buildEnvironment([{name:'baseUrl',value:'https://example.test'}])),/Unresolved/)
  assert.throws(()=>resolveTemplate('{{a}}',{a:'{{b}}',b:'{{a}}'}),/Circular/)
  assert.throws(()=>buildEnvironment([{name:'baseUrl',value:'old'},{name:'baseUrl',value:'override'}]),/Duplicate/)
  assert.throws(()=>buildEnvironment([{name:'bad key',value:'x'}]),/Invalid/)
  assert.throws(()=>resolveTemplate('{{bad key}}',{}),/Invalid/)
  assert.throws(()=>resolveTemplate('{{constructor}}',buildEnvironment([{name:'baseUrl',value:'https://example.test'}])),/Unresolved/)
})
test('recursive expansion is bounded before concatenation, including Unicode byte length',()=>{
  const rows=[{name:'a',value:'x'.repeat(32768)},{name:'b',value:'{{a}}'.repeat(8)},{name:'c',value:'{{b}}{{b}}'}]
  const env=buildEnvironment(rows)
  assert.equal(resolveTemplate('{{b}}',env).length,256*1024)
  assert.throws(()=>resolveTemplate('{{c}}',env),/too large/)
  assert.throws(()=>resolveTemplate('☕'.repeat(100_000),env),/too large/)
  assert.throws(()=>buildEnvironment([{name:'a',value:'☕'.repeat(12000)}]),/32 KiB/)
  assert.throws(()=>buildEnvironment(Array.from({length:66},(_,i)=>({name:'key'+i,value:'x'}))),/65 variables/)
})

test('legacy base URL becomes an ordinary variable without overriding explicit values',()=>{
  assert.deepEqual(environmentRows('https://legacy.test',[]),[{name:'baseUrl',value:'https://legacy.test'}])
  const explicit=[{name:'baseUrl',value:'https://explicit.test'},{name:'postId',value:'1'}]
  assert.deepEqual(environmentRows('https://legacy.test',explicit),explicit)
  assert.equal(resolveTemplate('{{baseUrl}}/posts/{{postId}}',buildEnvironment(explicit)),'https://explicit.test/posts/1')
  assert.deepEqual(environmentRows(undefined,[]),[])
  assert.throws(()=>resolveTemplate('{{baseUrl}}',buildEnvironment()),/Unresolved/)
  assert.equal(environmentRows('https://legacy.test',Array.from({length:64},(_,i)=>({name:'v'+i,value:''}))).length,65)
})
