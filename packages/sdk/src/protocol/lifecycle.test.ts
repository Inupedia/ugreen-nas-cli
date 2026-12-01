import http from 'node:http'
import { describe, expect, it } from 'vitest'
import { OpenCLIClient, encodeMessage, type ProtoCatalog } from '../index.js'

const catalog: ProtoCatalog = {
  messages: {
    'demo.Empty': { fields: [] },
    'demo.Out': { fields: [{ name: 'value', number: 1, type: 'STRING' }] },
  },
  services: { 'demo.Svc': { methods: { Echo: { input: 'demo.Empty', output: 'demo.Out' } } } },
  enums: {},
}

function payload() {
  return encodeMessage(catalog, 'demo.Out', { value: 'ok' })
}

describe('connection lifecycle', () => {
  it('limits concurrent requests per client and can close', async () => {
    const body = payload()
    let open = 0
    let max = 0
    const server = http.createServer((req, res) => {
      open += 1
      max = Math.max(max, open)
      setTimeout(() => {
        open -= 1
        res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
        res.end(body)
      }, 80)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      maxConcurrent: 1,
    })
    try {
      await Promise.all([
        client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog }),
        client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog }),
      ])
      expect(max).toBe(1)
      client.close()
      expect(client.status().closed).toBe(true)
      await expect(client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })).rejects.toMatchObject({
        code: 'closed',
      })
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('aborts an in-flight request', async () => {
    const server = http.createServer(() => {
      /* never respond */
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 5_000,
    })
    const controller = new AbortController()
    const pending = client.call({
      socketId: 's',
      service: 'demo.Svc',
      method: 'Echo',
      request: {},
      catalog,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 30)
    await expect(pending).rejects.toMatchObject({ code: 'aborted' })
    client.close()
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  })

  it('aborts a queued request before it reaches the server', async () => {
    let connections = 0
    let opened: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      opened = resolve
    })
    const server = http.createServer((req, res) => {
      connections += 1
      opened()
      req.resume()
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
        res.end(payload())
      }, 200)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      maxConcurrent: 1,
      timeoutMs: 5_000,
    })
    const first = client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })
    await gate
    const controller = new AbortController()
    const second = client.call({
      socketId: 's',
      service: 'demo.Svc',
      method: 'Echo',
      request: {},
      catalog,
      signal: controller.signal,
    })
    controller.abort()
    await expect(second).rejects.toMatchObject({ code: 'aborted' })
    expect(connections).toBe(1)
    client.close()
    await expect(first).rejects.toMatchObject({ code: 'closed' })
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  })

  it('does not retry a call unless it is marked idempotent', async () => {
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      req.resume()
      res.writeHead(503)
      res.end('unavailable')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
    })
    try {
      await expect(
        client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog, retry: 3 }),
      ).rejects.toBeTruthy()
      expect(hits).toBe(1)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })
})
