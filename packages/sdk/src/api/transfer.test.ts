import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FileApi } from './file.js'
import type { UgreenNasClient } from '../client.js'

function fakeClient(handler: (options?: { signal?: AbortSignal }) => Promise<Record<string, unknown>> | Record<string, unknown>) {
  return {
    call: async (_socket: string, _service: string, _method: string, _request: Record<string, unknown>, options?: { signal?: AbortSignal }) =>
      handler(options),
  } as unknown as UgreenNasClient
}

describe('downloadTo', () => {
  it('writes a partial file and replaces the destination only after success', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    const file = new FileApi(
      fakeClient(async () => ({ data: Buffer.from('abc').toString('base64'), eof: true })),
    )
    const saved = await file.downloadTo('/remote/out.bin', dest)
    expect(saved.bytes).toBe(3)
    expect(readFileSync(dest, 'utf8')).toBe('abc')
    expect(existsSync(`${dest}.partial`)).toBe(false)
  })

  it('refuses to replace an existing local file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    writeFileSync(dest, 'keep')
    const file = new FileApi(
      fakeClient(async () => ({ data: Buffer.from('new').toString('base64'), eof: true })),
    )
    await expect(file.downloadTo('/remote/out.bin', dest)).rejects.toMatchObject({ code: 'local_exists' })
    expect(readFileSync(dest, 'utf8')).toBe('keep')
    expect(existsSync(`${dest}.partial`)).toBe(false)
  })

  it('deletes an incomplete partial file unless keepPartial is set', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    const kept = join(dir, 'kept.bin')
    const failing = new FileApi(fakeClient(async () => Promise.reject(Object.assign(new Error('reset'), { code: 'network' }))))
    await expect(failing.downloadTo('/remote/out.bin', dest)).rejects.toThrow(/reset/)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.partial`)).toBe(false)
    await expect(failing.downloadTo('/remote/out.bin', kept, { keepPartial: true })).rejects.toThrow(/reset/)
    expect(existsSync(kept)).toBe(false)
    expect(existsSync(`${kept}.partial`)).toBe(true)
  })

  it('passes AbortSignal into the file read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const file = new FileApi(
      fakeClient(async (options) => {
        seen = options?.signal
        controller.abort()
        return { data: Buffer.from('x').toString('base64'), eof: true }
      }),
    )
    await file.downloadTo('/remote/out.bin', dest, { signal: controller.signal })
    expect(seen).toBe(controller.signal)
  })
})
