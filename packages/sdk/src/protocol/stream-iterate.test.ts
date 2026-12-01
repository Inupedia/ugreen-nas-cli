import { describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { OpenCLIClient, encodeMessage, type ProtoCatalog } from '../index.js'

const catalog: ProtoCatalog = {
  messages: {
    'demo.Empty': { fields: [] },
    'demo.Out': { fields: [{ name: 'value', number: 1, type: 'STRING' }] },
  },
  services: {
    'demo.Svc': {
      methods: {
        Stream: { input: 'demo.Empty', output: 'demo.Out', serverStreaming: true },
      },
    },
  },
  enums: {},
}

function frame(value: string) {
  return Buffer.concat([Buffer.from([0x01]), encodeMessage(catalog, 'demo.Out', { value })])
}

describe('websocket iteration', () => {
  it('yields the first frame before the server finishes', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await new Promise<void>((resolve) => wss.on('listening', () => resolve()))
    const address = wss.address()
    if (!address || typeof address === 'string') throw new Error('expected a tcp port')
    wss.on('connection', (socket) => {
      socket.once('message', () => {
        socket.send(frame('one'))
        void gate.then(() => {
          socket.send(frame('two'))
          socket.send(Buffer.from([0x13]))
        })
      })
    })
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${address.port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 5_000,
    })
    try {
      const frames = client.iterateStream({
        socketId: 's',
        service: 'demo.Svc',
        method: 'Stream',
        request: {},
        catalog,
      })
      const first = await Promise.race([
        frames.next(),
        new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('buffered until completion')), 400)),
      ])
      expect(first.done).toBe(false)
      expect(first.value).toMatchObject({ value: 'one' })
      release()
      const second = await frames.next()
      expect(second.value).toMatchObject({ value: 'two' })
      const end = await frames.next()
      expect(end.done).toBe(true)
    } finally {
      client.close()
      await new Promise<void>((resolve, reject) => wss.close((error) => (error ? reject(error) : resolve())))
    }
  })

  it('closes an active socket when the client closes', async () => {
    let closed = false
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await new Promise<void>((resolve) => wss.on('listening', () => resolve()))
    const address = wss.address()
    if (!address || typeof address === 'string') throw new Error('expected a tcp port')
    wss.on('connection', (socket) => {
      socket.once('message', () => socket.send(frame('one')))
      socket.on('close', () => {
        closed = true
      })
    })
    const client = new OpenCLIClient({
      endpoint: `http://127.0.0.1:${address.port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 5_000,
    })
    const frames = client.iterateStream({
      socketId: 's',
      service: 'demo.Svc',
      method: 'Stream',
      request: {},
      catalog,
    })
    await frames.next()
    client.close()
    await expect(frames.next()).rejects.toMatchObject({ code: 'closed' })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(closed).toBe(true)
    await new Promise<void>((resolve, reject) => wss.close((error) => (error ? reject(error) : resolve())))
  })
})
