import http from 'node:http'

const shops = [
  { id: 1, name: 'CafeLatte', city: 'Valencia', rating: 4.8 },
  { id: 2, name: 'Bean & Bloom', city: 'Northridge', rating: 4.5 }
]
const tools = [
  { name: 'list_coffee_shops', description: 'List shops in the disposable local CafeLatte fixture.',
    inputSchema: { type: 'object', properties: { city: { type: 'string', description: 'Optional city filter' } } } },
  { name: 'echo_message', description: 'Return a supplied test message; no external side effects.',
    inputSchema: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } } }
]
const resources = [
  { uri: 'demo://coffee/shops', name: 'Coffee shop catalog', description: 'Sample coffee shop data.', mimeType: 'application/json' }
]
const prompts = [
  { name: 'coffee_shop_summary', description: 'A template to summarize the local sample coffee shops.',
    arguments: [{ name: 'city', description: 'City to summarize', required: true }] }
]

export async function startMcpFixture({ port = 5001, testMode = false } = {}) {
  const calls = []
  const server = http.createServer(async (request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }).end()
      return
    }
    if (!['/mcp', '/mcp-sse'].includes(request.url)) { response.writeHead(404).end(); return }
    if (request.method === 'GET') { response.writeHead(405).end(); return }
    if (request.method === 'DELETE') { response.writeHead(204).end(); return }
    if (request.method !== 'POST') { response.writeHead(405).end(); return }

    try {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const message = JSON.parse(Buffer.concat(chunks).toString())
      calls.push({ method: message.method, params: message.params, testHeader: request.headers['x-mcp-test'] })
      if (!Object.hasOwn(message, 'id')) { response.writeHead(202).end(); return }

      const send = (result, error = undefined) => {
        const body = JSON.stringify({ jsonrpc: '2.0', id: message.id, ...(error ? { error } : { result }) })
        if (request.url === '/mcp-sse') {
          response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
          response.end('event: message\ndata: ' + body + '\n\n')
        } else {
          response.writeHead(200, { 'Content-Type': 'application/json' }).end(body)
        }
      }
      switch (message.method) {
        case 'initialize': send({ protocolVersion: '2025-11-25',
          capabilities: { tools: {}, resources: {}, prompts: {} },
          serverInfo: { name: 'CafeLatte MCP Demo', version: '1.0.0' },
          instructions: 'Controlled local fixture; no production data.' }); return
        case 'ping': send({}); return
        case 'tools/list':
          if (testMode && !message.params?.cursor) { send({ tools, nextCursor: 'second-page' }); return }
          send({ tools: testMode ? [{ name: 'large_display', description: 'Test fixture display cap', inputSchema: { type: 'object' } },
            { name: 'oversized_result', description: 'Test fixture wire cap', inputSchema: { type: 'object' } }] : tools }); return
        case 'resources/list': send({ resources }); return
        case 'resources/templates/list': send({ resourceTemplates: [] }); return
        case 'prompts/list': send({ prompts }); return
        case 'tools/call': {
          const { name, arguments: args = {} } = message.params ?? {}
          if (name === 'list_coffee_shops') {
            const data = args.city ? shops.filter(s => s.city.toLowerCase() === String(args.city).toLowerCase()) : shops
            send({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], isError: false }); return
          }
          if (name === 'echo_message') {
            send({ content: [{ type: 'text', text: 'Echo: ' + String(args.message ?? '') }], isError: false }); return
          }
          if (testMode && name === 'large_display') {
            send({ content: [{ type: 'text', text: 'x'.repeat(300_000) }], isError: false }); return
          }
          if (testMode && name === 'oversized_result') {
            send({ content: [{ type: 'text', text: 'x'.repeat(2_000_000) }], isError: false }); return
          }
          send(undefined, { code: -32602, message: 'Unknown fixture tool' }); return
        }
        case 'resources/read':
          send({ contents: [{ uri: 'demo://coffee/shops', mimeType: 'application/json', text: JSON.stringify(shops, null, 2) }] }); return
        case 'prompts/get':
          send({ description: 'Local coffee shop summary prompt', messages: [{ role: 'user',
            content: { type: 'text', text: 'Summarize the sample coffee shops in ' + String(message.params?.arguments?.city ?? 'the local area') + '.' } }] }); return
        default:
          send(undefined, { code: -32601, message: 'Method not found' })
      }
    } catch (error) {
      if (!response.destroyed && !response.headersSent) response.writeHead(400).end()
      if (!request.destroyed && error.code !== 'ECONNRESET') console.error('Fixture request rejected.')
    }
  })
  await new Promise((resolve,reject) => server.listen(port, '127.0.0.1', resolve).once('error',reject))
  return { calls, stop: async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  } }
}
