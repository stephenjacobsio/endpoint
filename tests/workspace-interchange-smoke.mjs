import assert from 'node:assert/strict'

// Uses the authenticated same-origin HTTP helper from the organization integration suite.
export async function testWorkspaceInterchange(call) {
  const importDocument = (format, document, status = 200) =>
    call('/workspace/import', 'POST', { format, document: JSON.stringify(document) }, status)
  const exportDocument = (format, workspace) =>
    call('/workspace/export', 'POST', { format, workspace })
  const before = await call('/workspace')

  const postman = {
    info: { name: 'Example API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [{ key: 'baseUrl', value: 'https://jsonplaceholder.typicode.com' }, { key:'postId',value:'1' }, {key:'password',value:'123456'}, { key: 'token', value: 'env-secret-marker' }],
    event: [{ listen: 'prerequest', script: { exec: ['throw new Error("do-not-execute")'] } }],
    item: [{ name: 'Nested folder', item: [{ name: 'Create record', request: {
      method: 'POST',
      url: { raw: 'https://user:url-secret-marker@example.test/records?token=query-secret-marker&limit=2',
        query: [{ key: 'limit', value: '2' }] },
      header: [{ key: 'Authorization', value: 'Bearer header-secret-marker' }, { key: 'Accept', value: 'application/json' }],
      body: { mode: 'raw', raw: '{"password":"body-secret-marker","message":"sample","nested":{"client_secret":"nested-secret-marker"}}' }
    }}]}]
  }
  const imported = await importDocument('postman', postman)
  const request = imported.workspace.requests[0]
  assert.equal(imported.workspace.collections[0].name, 'Example API')
  assert.equal(imported.workspace.folders.length, 1)
  assert.equal(request.folderId, imported.workspace.folders[0].id)
  assert.equal(request.method, 'POST')
  assert.equal(request.url, 'https://example.test/records')
  assert.equal(request.query.find(field => field.key === 'limit').value, '2')
  assert.equal(request.query.find(field => field.key === 'token').value, '')
  assert.equal(request.headers.find(field => field.key.toLowerCase() === 'authorization').value, '')
  assert.equal(JSON.parse(request.body).password, '')
  assert.equal(JSON.parse(request.body).message, 'sample')
  assert.deepEqual(imported.workspace.environments[0].variables,[{name:'baseUrl',value:'https://jsonplaceholder.typicode.com'},{name:'postId',value:'1'},{name:'password',value:''},{name:'token',value:''}])
  assert.equal(imported.workspace.environments[0].baseUrl,undefined)
  assert(imported.warnings.length > 0)
  for (const marker of ['env-secret-marker', 'url-secret-marker', 'query-secret-marker', 'header-secret-marker', 'body-secret-marker', 'nested-secret-marker', 'do-not-execute'])
    assert(!JSON.stringify(imported).includes(marker))

  for (const format of ['postman', 'openapi']) {
    const sanitized = await exportDocument(format, imported.workspace)
    const document = JSON.parse(sanitized.document)
    assert(sanitized.warnings.length > 0)
    assert(!sanitized.document.includes('secret-marker'))
    if (format === 'postman') {
      assert(document.info.schema.includes('v2.1.0'))
      assert.equal(document.item[0].item[0].request.method, 'POST')
    } else {
      assert(document.openapi.startsWith('3.'))
      assert(document.paths['/records'].post.responses.default)
    }
    const roundTrip = await importDocument(format, document)
    assert.equal(roundTrip.workspace.requests[0].method, 'POST')
  }

  // Indexed export preserves order, nesting and collection boundaries.
  const indexed = await importDocument('postman', {
    info:{ name:'Collection A', schema:postman.info.schema },
    item:[{name:'First Folder',item:[{name:'Nested Request',request:'https://postman-echo.com/get'}]},
      {name:'Second Folder',item:[]},{name:'Root Request',request:'https://postman-echo.com/get'}]
  })
  const multi = structuredClone(indexed.workspace)
  multi.collections.push({id:'collection-b',name:'Collection B'})
  multi.requests.push({...multi.requests[0],id:'request-b',collectionId:'collection-b',folderId:null,name:'Second Collection Request'})
  const indexedExport=JSON.parse((await exportDocument('postman',multi)).document)
  assert.deepEqual(indexedExport.item.map(item=>item.name),['Collection A','Collection B'])
  assert.deepEqual(indexedExport.item[0].item.map(item=>item.name),['First Folder','Second Folder','Root Request'])
  assert.equal(indexedExport.item[0].item[0].item[0].name,'Nested Request')
  assert.deepEqual(indexedExport.item[1].item.map(item=>item.name),['Second Collection Request'])

  // Test export of actual saved drafts, not just already-sanitized imports.
  const unsanitized = structuredClone(imported.workspace)
  unsanitized.requests[0].url = 'https://user:export-url-secret@example.test/records?token=export-query-secret'
  unsanitized.requests[0].query = [{ key: 'token', value: 'export-query-secret', enabled: true }]
  unsanitized.requests[0].headers.push({ key: 'X-Custom', value: 'export-arbitrary-header-secret', enabled: true })
  unsanitized.requests[0].body = '{"secret":"export-json-secret","sample":1}'
  unsanitized.environments[0].variables.push({ name: 'custom', value: 'export-arbitrary-variable-secret' })
  for (const format of ['postman', 'openapi']) {
    const exported = await exportDocument(format, unsanitized)
    for (const marker of ['export-url-secret', 'export-query-secret', 'export-arbitrary-header-secret', 'export-json-secret', 'export-arbitrary-variable-secret'])
      assert(!exported.document.includes(marker), 'Export leaked ' + marker)
    assert(exported.warnings.some(warning => /review arbitrary/i.test(warning)))
  }

  const api = {
    openapi: '3.0.3', info: { title: 'Catalog API', version: '1' },
    servers: [{ url: 'https://example.test' }],
    components: { schemas: { Item: { type: 'object', properties: {
      title: { type: 'string' }, secret: { type: 'string', default: 'schema-secret-marker' }
    } } } },
    paths: { '/items/{id}': { get: { summary: 'Read an item',
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        { name: 'api_key', in: 'query', schema: { type: 'string', default: 'openapi-secret-marker' } },
        { '$ref': 'https://example.invalid/private-reference.json' }],
      responses: { default: { description: 'OK' } }
    }, post: { summary: 'Create an item', requestBody: { content: {
      'application/json': { schema: { '$ref': '#/components/schemas/Item' } }
    } }, responses: { default: { description: 'OK' } } } } }
  }
  const open = await importDocument('openapi', api)
  assert.equal(open.workspace.requests.length, 2)
  assert.equal(open.workspace.environments[0].baseUrl, undefined)
  assert.equal(open.workspace.environments[0].variables.find(variable=>variable.name==='baseUrl').value,'https://example.test')
  assert(open.workspace.environments[0].variables.some(variable => variable.name === 'id'))
  assert(open.workspace.requests.every(item => item.url.includes('{{id}}')))
  assert(!JSON.stringify(open).includes('openapi-secret-marker'))
  assert(!JSON.stringify(open).includes('schema-secret-marker'))
  assert.equal(JSON.parse(open.workspace.requests.find(item => item.method === 'POST').body).title, '')
  assert(!JSON.stringify(open).includes('private-reference.json'))
  assert(open.warnings.some(warning => /reference/i.test(warning)))

  await importDocument('postman', { info: { name: 'Invalid' }, item: [] }, 400)
  await importDocument('openapi', { openapi: '2.0', paths: {} }, 400)
  await importDocument('other', api, 400)
  await call('/workspace/import', 'POST', { format: 'postman', document: 'not-json' }, 400)
  await call('/workspace/import', 'POST', { format: 'postman', document: 'x'.repeat(513 * 1024) }, 400)
  await importDocument('postman', { ...postman, item: Array.from({ length: 201 }, (_, i) => ({
    name: 'Request ' + i, request: 'https://example.test'
  })) }, 400)
  const after = await call('/workspace')
  assert.equal(after.revision, before.revision, 'Import/export must never save changes')
  console.log('Postman/OpenAPI bounded JSON import/export, redaction, nested folders, ignored references and no persistence verified.')
}
