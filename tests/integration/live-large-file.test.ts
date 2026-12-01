/**
 * Opt-in live transfer. Set UGREEN_LARGE_BYTES (for example 1073741824) to run it.
 * Writes only under ugreen-nas-sdk-test-* and forever-deletes that directory.
 */
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../../packages/sdk/src/index.js'

function loadDotEnv(): void {
  const path = resolve(process.cwd(), '.env')
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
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
const enabled = Number.isFinite(bytes) && bytes >= 32 * 1024 * 1024 && Boolean(token && endpoint)

describe.skipIf(!enabled)('live large file', () => {
  it('uploads and downloads a bounded file with matching sha256', async () => {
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
    let remaining = bytes
    const output = createWriteStream(source)
    while (remaining > 0) {
      const size = Math.min(chunk, remaining)
      const block = randomBytes(size)
      hash.update(block)
      if (!output.write(block)) await new Promise((resolve) => output.once('drain', resolve))
      remaining -= size
    }
    await new Promise<void>((resolve, reject) => {
      output.end(() => resolve())
      output.once('error', reject)
    })
    const expected = hash.digest('hex')
    const samples: Array<NodeJS.MemoryUsage> = []
    const timer = setInterval(() => samples.push(process.memoryUsage()), 20)
    timer.unref()
    const baseline = process.memoryUsage()
    let remoteDir = ''
    try {
      const personal = await client.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER', page: 1, limit: 20 })
      const entries =
        (personal as { data?: { file_list?: { files?: { path?: string; file_type?: number; name?: string }[] } } })?.data
          ?.file_list?.files || []
      const homeDir =
        entries.find((file) => file.path?.startsWith('/home/') && (file.file_type === 1 || /Others/i.test(file.name || '')))
          ?.path || entries.find((file) => file.path?.startsWith('/home/'))?.path
      expect(homeDir).toBeTruthy()
      remoteDir = `${homeDir!.replace(/\/$/, '')}/ugreen-nas-sdk-test-large-${Date.now()}`
      await client.file.mkdir(remoteDir)
      const remote = `${remoteDir}/blob.bin`
      await client.file.uploadFrom(remote, source, { onConflict: 'rename', verify: true, timeoutMs: 600_000 })
      await client.file.downloadTo(remote, copy, { overwrite: true })
      const check = createHash('sha256')
      await pipeline(createReadStream(copy), check)
      expect(check.digest('hex')).toBe(expected)
      const peak = (key: 'rss' | 'heapUsed' | 'external' | 'arrayBuffers') =>
        samples.reduce((max, item) => Math.max(max, item[key]), baseline[key])
      expect(peak('arrayBuffers')).toBeLessThan(bytes / 2)
      expect(peak('rss') - baseline.rss).toBeLessThan(bytes / 2 + 32 * 1024 * 1024)
    } finally {
      clearInterval(timer)
      if (remoteDir) {
        try {
          await client.file.remove(remoteDir, { forever: true, confirm: true })
        } catch {
          /* best-effort cleanup */
        }
      }
      client.close()
      rmSync(localDir, { recursive: true, force: true })
    }
  }, Math.max(180_000, bytes / (1024 * 1024) * 5_000))
})
