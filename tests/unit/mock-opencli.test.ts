import http from 'node:http'
import { describe, expect, it } from 'vitest'
import { OpenCLIClient, encodeMessage, decodeMessage, type ProtoCatalog } from '../../packages/sdk/src/index.js'

const catalog: ProtoCatalog = {
  messages: {
    'demo.Empty': { fields: [] },
    'demo.Out': { fields: [{ name: 'value', number: 1, type: 'STRING' }] },
  },
  services: {
    'demo.Svc': { methods: { Echo: { input: 'demo.Empty', output: 'demo.Out' } } },
  },
  enums: {},
}

describe('mock OpenCLI server', () => {
  it('decodes unary protobuf response', async () => {
    const payload = encodeMessage(catalog, 'demo.Out', { value: 'ok' })
    const server = http.createServer((req, res) => {
      expect(req.headers.authorization).toMatch(/^Bearer /)
      expect(req.headers['content-type']).toBe('application/x-protobuf')
      res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
      res.end(payload)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try {
      const client = new OpenCLIClient({
        endpoint: `http://127.0.0.1:${port}`,
        token: 'ugpoa_v1.test.secret',
        tls: { mode: 'strict' },
        allowInsecureHttp: true,
      })
      const result = await client.call({
        socketId: 'demo.socket',
        service: 'demo.Svc',
        method: 'Echo',
        request: {},
        catalog,
      })
      expect(result.value).toEqual({ value: 'ok' })
      expect(decodeMessage(catalog, 'demo.Out', result.raw)).toEqual({ value: 'ok' })
    } finally {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())))
    }
  })
})
