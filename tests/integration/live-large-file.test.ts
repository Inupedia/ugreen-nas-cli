/**
 * Opt-in live transfer. Set UGREEN_LARGE_BYTES (for example 1073741824) to run it.
 * Writes only under ugreen-nas-sdk-test-* and forever-deletes that directory.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../../packages/sdk/src/index.js'

function loadDotEnv(): void {
  const path = new URL('../../.env', import.meta.url)
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = value
  }
}

loadDotEnv()

const bytes = Number(process.env.UGREEN_LARGE_BYTES || 0)
const token = process.env.UGREEN_NAS_TOKEN
const endpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
const enabled = process.env.UGREEN_LARGE_BYTES !== undefined

describe.skipIf(!enabled)('live large file', () => {
  it('uploads and downloads a bounded file with matching sha256', async () => {
    expect(Number.isSafeInteger(bytes) && bytes >= 32 * 1024 * 1024, 'UGREEN_LARGE_BYTES must be an integer of at least 32 MiB').toBe(true)
    expect(Boolean(endpoint && token), 'Live NAS endpoint and token are required').toBe(true)
    const client = new UgreenNasClient({
      endpoint: endpoint!,
      token: token!,
      tls: { mode: 'strict' },
      timeoutMs: 120_000,
    })
    const localDir = mkdtempSync(join(tmpdir(), 'ugreen-large-'))
    const source = join(localDir, 'source.bin')
    const copy = join(localDir, 'copy.bin')
    const hash = createHash('sha256')
    const chunk = 1024 * 1024
    let remoteDir: string | undefined
    let timer: NodeJS.Timeout | undefined
    try {
      function* sourceBlocks() {
        for (let remaining = bytes; remaining > 0; remaining -= chunk) {
          const block = randomBytes(Math.min(chunk, remaining))
          hash.update(block)
          yield block
        }
      }
      await pipeline(Readable.from(sourceBlocks()), createWriteStream(source))
      const expected = hash.digest('hex')
      const baseline = process.memoryUsage()
      let peakArrayBuffers = baseline.arrayBuffers
      let peakRss = baseline.rss
      timer = setInterval(() => {
        const sample = process.memoryUsage()
        peakArrayBuffers = Math.max(peakArrayBuffers, sample.arrayBuffers)
        peakRss = Math.max(peakRss, sample.rss)
      }, 20)
      timer.unref()
      const personal = await client.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER', page: 1, limit: 20 })
      const entries =
        (personal as { data?: { file_list?: { files?: { path?: string; file_type?: number; name?: string }[] } } })?.data
          ?.file_list?.files || []
      const homeDir =
        entries.find((file) => file.path?.startsWith('/home/') && (file.file_type === 1 || /Others/i.test(file.name || '')))
          ?.path || entries.find((file) => file.path?.startsWith('/home/'))?.path
      expect(homeDir).toBeTruthy()
      const fixture = `${homeDir!.replace(/\/$/, '')}/ugreen-nas-sdk-test-large-${randomUUID()}`
      await client.file.mkdir(fixture)
      remoteDir = fixture
      const remote = `${remoteDir}/blob.bin`
      let uploaded = 0
      try {
        await client.file.uploadFrom(remote, source, {
          onConflict: 'rename',
          verify: true,
          timeoutMs: 600_000,
          onProgress: ({ transferred }) => { uploaded = transferred },
        })
      } catch (cause) {
        throw new Error(`Live upload failed after reading ${uploaded} of ${bytes} source bytes`, { cause })
      }
      expect((await client.file.downloadTo(remote, copy)).bytes).toBe(bytes)
      const check = createHash('sha256')
      for await (const block of createReadStream(copy)) check.update(block)
      expect(check.digest('hex')).toBe(expected)
      expect(peakArrayBuffers - baseline.arrayBuffers).toBeLessThan(Math.max(bytes / 2, 64 * chunk))
      expect(peakRss - baseline.rss).toBeLessThan(Math.max(bytes / 2 + 32 * chunk, 96 * chunk))
    } finally {
      clearInterval(timer)
      try {
        if (remoteDir) await client.file.remove(remoteDir, { forever: true, confirm: true })
      } finally {
        client.close()
        rmSync(localDir, { recursive: true, force: true })
      }
    }
  }, Math.max(180_000, (bytes || 0) / (1024 * 1024) * 5_000))
})
