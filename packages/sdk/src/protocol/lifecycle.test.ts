import http from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { OpenCLIClient, RPC_METHODS, UgreenNasClient, encodeMessage, type ProtoCatalog } from '../index.js'
import { isReplayableRead } from '../rpc-semantics.js'
import { relayRefreshPlan } from './opencli.js'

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

  it('rejects a response that closes before it ends', async () => {
    const server = http.createServer((req, res) => {
      req.resume()
      res.writeHead(200, { 'content-type': 'application/x-protobuf' })
      res.write('partial')
      res.destroy()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 2_000,
    })
    try {
      await expect(client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })).rejects.toMatchObject({
        code: 'network',
      })
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('rejects a response larger than the configured limit', async () => {
    const server = http.createServer((req, res) => {
      req.resume()
      res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
      res.end(Buffer.alloc(64, 1))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      maxResponseBytes: 16,
    })
    try {
      await expect(client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })).rejects.toMatchObject({
        code: 'payload_too_large',
      })
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('refreshes a cached UGREENlink relay and retries only an idempotent read', async () => {
    expect(relayRefreshPlan(true, false, 'network')).toBe('drop')
    expect(relayRefreshPlan(true, true, 'timeout')).toBe('retry')
    expect(relayRefreshPlan(false, true, 'network')).toBe('none')
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      req.resume()
      res.destroy()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 2_000,
    })
    ;(client as unknown as { relay: boolean }).relay = true
    try {
      await expect(
        client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog, idempotent: true }),
      ).rejects.toMatchObject({ code: 'network' })
      expect(hits).toBe(2)
      expect(client.status().endpointResolved).toBe(false)
      hits = 0
      await expect(client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })).rejects.toMatchObject({
        code: 'network',
      })
      expect(hits).toBe(1)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('looks up a UGREENlink id once until the relay is refreshed', async () => {
    let calls = 0
    const client = new OpenCLIClient({
      endpoint: 'abc123',
      token: 'ugpoa_v1.test.secret',
      fetchImpl: async () => {
        calls += 1
        return new Response(
          JSON.stringify({ code: 200, data: { alias: 'abc123', relayDomain: 'cn79.ug.link' } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      },
      lookupImpl: (async (hostname: string) => {
        if (hostname === 'abc123') throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' })
        return { address: '8.8.8.8', family: 4 }
      }) as never,
    })
    try {
      await client.ensureEndpoint()
      await client.ensureEndpoint()
      expect(calls).toBe(1)
      expect(client.status().relay).toBe(true)
      client.refreshRelay()
      await client.ensureEndpoint()
      expect(calls).toBe(2)
    } finally {
      client.close()
    }
  })

  it('uses the reviewed unary-read policy for domain RPCs', async () => {
    const client = new UgreenNasClient({ endpoint: 'https://nas.example', token: 'test' })
    const call = vi.spyOn(client.transport, 'call').mockResolvedValue({ value: {}, raw: Buffer.alloc(0), headers: {} })
    try {
      await client.ctl.osIdentity()
      await client.storage.volumes()
      await client.file.remove('/test', { confirm: true })
      await client.rpc.call('storage.Storage', 'VolumeList', {}, { idempotent: false })
      expect(call.mock.calls.map(([options]) => [options.method, options.idempotent])).toEqual([
        ['GetOsIdentity', true], ['VolumeList', true], ['DelPath', false], ['VolumeList', false],
      ])
      for (const method of Object.values(RPC_METHODS)) {
        if (method.serverStreaming || method.clientStreaming) {
          expect(isReplayableRead(method.service, method.method)).toBe(false)
        }
      }
    } finally {
      client.close()
    }
  })

  it('keeps the newest cached relay when an earlier lookup finishes last', async () => {
    let finishOld!: (response: Response) => void
    const oldResponse = new Promise<Response>((resolve) => { finishOld = resolve })
    const relayResponse = (relayDomain: string) => Response.json({ code: 200, data: { alias: 'abc123', relayDomain } })
    const fetchImpl = vi.fn<typeof fetch>()
      .mockReturnValueOnce(oldResponse)
      .mockResolvedValueOnce(relayResponse('cn80.ug.link'))
    const client = new OpenCLIClient({
      endpoint: 'abc123',
      token: 'test',
      fetchImpl,
      lookupImpl: (async (hostname: string) => {
        if (hostname === 'abc123') throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' })
        return { address: '8.8.8.8', family: 4 }
      }) as never,
    })
    try {
      const oldLookup = client.ensureEndpoint()
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
      client.refreshRelay()
      expect(await client.ensureEndpoint()).toContain('cn80.ug.link')
      finishOld(relayResponse('cn79.ug.link'))
      await oldLookup
      expect(await client.ensureEndpoint()).toContain('cn80.ug.link')
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    } finally {
      client.close()
    }
  })

  it('does not retry a non-idempotent network failure or an explicit retry of zero', async () => {
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      req.resume()
      res.destroy()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 2_000,
    })
    try {
      await expect(client.call({
        socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog, retry: 5,
      })).rejects.toMatchObject({ code: 'network' })
      expect(hits).toBe(1)
      hits = 0
      await expect(client.call({
        socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog, idempotent: true, retry: 0,
      })).rejects.toMatchObject({ code: 'network' })
      expect(hits).toBe(1)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('emits redacted diagnostics and backs off an idempotent relay retry', async () => {
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      req.resume()
      if (hits === 1) {
        res.destroy()
        return
      }
      res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
      res.end(payload())
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const token = 'ugpoa_v1.test.secret'
    const client = new UgreenNasClient({
      endpoint: `http://127.0.0.1:${port}`,
      token,
      allowInsecureHttp: true,
      timeoutMs: 2_000,
    })
    ;(client.transport as unknown as { relay: boolean }).relay = true
    const seen: string[] = []
    client.on('request:start', (event) => seen.push(JSON.stringify(event)))
    client.on('request:retry', (event) => seen.push(JSON.stringify(event)))
    client.on('request:complete', (event) => seen.push(JSON.stringify(event)))
    client.on('relay:refresh', (event) => seen.push(JSON.stringify(event)))
    client.on('transport:error', (event) => seen.push(JSON.stringify(event)))
    try {
      await client.transport.call({
        socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog, idempotent: true,
      })
      expect(hits).toBe(2)
      expect(seen.some((line) => line.includes('"attempt":1'))).toBe(true)
      expect(seen.some((line) => line.includes('relay:refresh') || line.includes('"reason":"transport"'))).toBe(true)
      expect(seen.join('\n')).not.toContain(token)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('lowers relay concurrency after consecutive transport errors', async () => {
    let fail = true
    let open = 0
    let max = 0
    const server = http.createServer((req, res) => {
      open += 1
      max = Math.max(max, open)
      req.resume()
      if (fail) {
        open -= 1
        res.destroy()
        return
      }
      setTimeout(() => {
        open -= 1
        res.writeHead(200, { 'content-type': 'application/x-protobuf', 'x-grpc-code': '0' })
        res.end(payload())
      }, 50)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      maxConcurrent: 4,
      timeoutMs: 2_000,
    })
    ;(client as unknown as { relay: boolean }).relay = true
    const call = () => client.call({ socketId: 's', service: 'demo.Svc', method: 'Echo', request: {}, catalog })
    try {
      await Promise.all([call(), call(), call(), call()].map((pending) => pending.catch(() => undefined)))
      expect(client.status().effectiveConcurrency).toBe(1)
      fail = false
      max = 0
      await Promise.all([call(), call(), call(), call()])
      expect(max).toBe(1)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })
})
