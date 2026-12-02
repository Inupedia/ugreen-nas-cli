import { writeFileSync, mkdtempSync } from 'node:fs'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate } from 'selfsigned'
import { beforeAll, describe, expect, it } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import { OpenCLIError } from '../errors.js'
import { createAgents, loadPinStore } from './agent.js'

function listen({ cert, private: key }: { cert: string; private: string }) {
  const hits: string[] = []
  const server = https.createServer({ cert, key }, (req, res) => {
    hits.push(String(req.headers.authorization || ''))
    res.writeHead(200)
    res.end('ok')
  })
  const wss = new WebSocketServer({ server })
  wss.on('connection', (socket, req) => {
    hits.push(`ws:${String(req.headers.authorization || '')}`)
    socket.close()
  })
  return new Promise<{ server: https.Server; port: number; hits: string[] }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0, hits })
    })
  })
}

function close(server: https.Server) {
  return new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

function request(agent: https.Agent, port: number) {
  return new Promise<number>((resolve, reject) => {
    const req = https.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        headers: { Authorization: 'Bearer ugpoa_v1.test.secret' },
        agent,
        rejectUnauthorized: false,
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode || 0))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

function connectWebSocket(agent: https.Agent, port: number) {
  return new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(`wss://127.0.0.1:${port}/`, {
      agent,
      headers: { Authorization: 'Bearer ugpoa_v1.test.secret' },
      rejectUnauthorized: false,
    })
    socket.once('open', () => resolve())
    socket.once('error', reject)
  })
}

describe('TOFU handshake', () => {
  let firstIdentity: Awaited<ReturnType<typeof generate>>
  let secondIdentity: Awaited<ReturnType<typeof generate>>

  beforeAll(async () => {
    const subject = [{ name: 'commonName', value: 'ugreen-nas-test' }]
    ;[firstIdentity, secondIdentity] = await Promise.all([generate(subject), generate(subject)])
  })

  it('pins the first certificate, accepts it again, and rejects a replacement before the token is sent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-pin-'))
    const pinPath = join(dir, 'pins.json')
    const agents = createAgents({ mode: 'tofu', pinStorePath: pinPath })
    const first = await listen(firstIdentity)
    try {
      expect(await request(agents.httpsAgent, first.port)).toBe(200)
      expect(first.hits).toEqual(['Bearer ugpoa_v1.test.secret'])
      expect(await request(agents.httpsAgent, first.port)).toBe(200)
      await connectWebSocket(agents.httpsAgent, first.port)
      expect(first.hits.some((hit) => hit.startsWith('ws:Bearer'))).toBe(true)
    } finally {
      await close(first.server)
    }

    const second = await listen(secondIdentity)
    try {
      await expect(request(agents.httpsAgent, second.port)).rejects.toBeInstanceOf(OpenCLIError)
      await expect(connectWebSocket(agents.httpsAgent, second.port)).rejects.toBeTruthy()
      expect(second.hits).toEqual([])
    } finally {
      await close(second.server)
    }
    const store = loadPinStore(pinPath)
    expect(store['127.0.0.1']?.fingerprintSha256).toMatch(/^[a-f0-9]{64}$/)
  })

  it('refuses a damaged pin file instead of trusting the new certificate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-pin-'))
    const pinPath = join(dir, 'pins.json')
    writeFileSync(pinPath, '{')
    const agents = createAgents({ mode: 'tofu', pinStorePath: pinPath })
    const server = await listen(firstIdentity)
    try {
      await expect(request(agents.httpsAgent, server.port)).rejects.toMatchObject({ code: 'tls_pin_corrupt' })
      expect(server.hits).toEqual([])
    } finally {
      await close(server.server)
    }
  })
})
