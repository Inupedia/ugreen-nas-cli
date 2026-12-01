import { createHash } from 'node:crypto'
import http from 'node:http'
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../client.js'
import { contentDisposition, streamMultipartFile } from './multipart.js'

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('expected a tcp port')
      resolve(address.port)
    })
  })
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
}

describe('streaming upload', () => {
  it('sends a local file in more than one chunk and keeps the declared length', async () => {
    const size = 8 * 1024 * 1024
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-up-'))
    const local = join(dir, 'blob.bin')
    writeFileSync(local, Buffer.alloc(size, 7))
    let firstChunk = Number.POSITIVE_INFINITY
    let received = 0
    const server = http.createServer((req, res) => {
      req.on('data', (chunk: Buffer) => {
        if (firstChunk === Number.POSITIVE_INFINITY) firstChunk = chunk.length
        received += chunk.length
      })
      req.on('end', () => {
        res.writeHead(200, { 'x-grpc-code': '0', 'content-type': 'application/x-protobuf' })
        res.end()
      })
    })
    const port = await listen(server)
    const client = new UgreenNasClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      timeoutMs: 20_000,
      maxConcurrent: 1,
    })
    const before = process.memoryUsage().heapUsed
    try {
      await client.file.uploadFrom('/remote/blob.bin', local, { verify: true, onConflict: 'rename' })
      expect(received).toBeGreaterThan(size)
      expect(firstChunk).toBeLessThan(size)
      expect(process.memoryUsage().heapUsed - before).toBeLessThan(size / 2)
    } finally {
      client.close()
      await close(server)
    }
  })

  it('counts an upload against the same concurrency limit as an RPC', async () => {
    let open = 0
    let max = 0
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const server = http.createServer((req, res) => {
      req.resume()
      open += 1
      max = Math.max(max, open)
      if (open === 1) release()
      setTimeout(() => {
        open -= 1
        res.writeHead(200, { 'x-grpc-code': '0', 'content-type': 'application/x-protobuf' })
        res.end()
      }, 120)
    })
    const port = await listen(server)
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-up-'))
    const local = join(dir, 'blob.bin')
    writeFileSync(local, Buffer.from('concurrent'))
    const client = new UgreenNasClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
      maxConcurrent: 1,
    })
    try {
      const first = client.ctl.osIdentity()
      await gate
      await client.file.uploadFrom('/remote/blob.bin', local, { verify: false, onConflict: 'rename' })
      await first
      expect(max).toBe(1)
    } finally {
      client.close()
      await close(server)
    }
  })

  it('does not upload when the file changes between the hash and the body', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-up-'))
    const local = join(dir, 'blob.bin')
    writeFileSync(local, Buffer.from('stable'))
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      req.resume()
      res.writeHead(200, { 'x-grpc-code': '0' })
      res.end()
    })
    const port = await listen(server)
    const client = new UgreenNasClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
    })
    try {
      await expect(
        client.file.uploadFrom('/remote/blob.bin', local, {
          onConflict: 'rename',
          onBeforeBody: () => appendFileSync(local, 'x'),
        }),
      ).rejects.toMatchObject({ code: 'file_changed' })
      expect(hits).toBe(0)
    } finally {
      client.close()
      await close(server)
    }
  })

  it('does not send a token when the upload is already aborted', async () => {
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      const auth = req.headers.authorization
      expect(auth).toBeUndefined()
      req.resume()
      res.end()
    })
    const port = await listen(server)
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-up-'))
    const local = join(dir, 'blob.bin')
    writeFileSync(local, Buffer.from('abc'))
    const client = new UgreenNasClient({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'ugpoa_v1.test.secret',
      allowInsecureHttp: true,
    })
    const controller = new AbortController()
    controller.abort()
    try {
      await expect(
        client.file.uploadFrom('/remote/blob.bin', local, { onConflict: 'rename', signal: controller.signal }),
      ).rejects.toMatchObject({ code: 'aborted' })
      expect(hits).toBe(0)
    } finally {
      client.close()
      await close(server)
    }
  })

  it('stops a stream that ends before the declared size', async () => {
    const framed = streamMultipartFile(Buffer.from('meta'), Readable.from([Buffer.from('short')]), 8, 'a.bin', 'application/octet-stream')
    await expect(async () => {
      for await (const _chunk of framed.stream) {
        /* drain */
      }
    }).rejects.toMatchObject({ code: 'incomplete_upload' })
  })

  it('escapes quotes and newlines in a multipart filename', async () => {
    const framed = streamMultipartFile(
      Buffer.from('meta'),
      Readable.from([Buffer.from('x')]),
      1,
      'a"b\r\n.exe',
      'application/octet-stream',
    )
    const chunks: Buffer[] = []
    for await (const chunk of framed.stream) chunks.push(Buffer.from(chunk))
    const text = Buffer.concat(chunks).toString('utf8')
    expect(text).toContain(contentDisposition('file', 'a"b\r\n.exe'))
    expect(text).not.toMatch(/filename="a"b/)
    expect(text).not.toMatch(/\r\n\.exe/)
    expect(createHash('sha256').update('x').digest('hex')).toHaveLength(64)
  })
})
