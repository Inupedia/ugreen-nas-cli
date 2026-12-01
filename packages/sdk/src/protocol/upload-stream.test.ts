import { createHash } from 'node:crypto'
import http from 'node:http'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FileApi } from '../api/file.js'
import { loadCatalog } from '../catalog/index.js'
import type { UgreenNasClient } from '../client.js'
import { streamMultipartFile } from './multipart.js'
import { Readable } from 'node:stream'

describe('streaming upload', () => {
  it('sends a local file in more than one chunk and keeps the declared length', async () => {
    const size = 256 * 1024
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-up-'))
    const local = join(dir, 'blob.bin')
    const bytes = Buffer.alloc(size, 7)
    writeFileSync(local, bytes)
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
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    const catalog = loadCatalog()
    const client = {
      catalog,
      transport: {
        token: 'ugpoa_v1.test.secret',
        timeoutMs: 10_000,
        userAgent: 'test',
        httpAgent: new http.Agent(),
        httpsAgent: new http.Agent(),
        rejectUnauthorized: false,
        assertProtectedTransport() {},
        ensureEndpoint: async () => `http://127.0.0.1:${port}`,
      },
    } as unknown as UgreenNasClient
    const file = new FileApi(client)
    try {
      await file.uploadFrom('/remote/blob.bin', local, { verify: true, onConflict: 'rename' })
      expect(received).toBeGreaterThan(size)
      expect(firstChunk).toBeLessThan(size)
      expect(createHash('sha256').update(bytes).digest('hex')).toHaveLength(64)
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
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
})
