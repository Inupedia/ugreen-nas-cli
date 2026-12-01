import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
    expect(readdirSync(dir).filter((name) => name.endsWith('.partial'))).toEqual([])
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
    expect(readdirSync(dir).filter((name) => name.endsWith('.partial'))).toEqual([])
  })

  it('deletes an incomplete partial file unless keepPartial is set', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    const kept = join(dir, 'kept.bin')
    const failing = new FileApi(fakeClient(async () => Promise.reject(Object.assign(new Error('reset'), { code: 'network' }))))
    await expect(failing.downloadTo('/remote/out.bin', dest)).rejects.toThrow(/reset/)
    expect(readdirSync(dir).some((name) => name === 'out.bin' || name.endsWith('.partial'))).toBe(false)
    await expect(failing.downloadTo('/remote/out.bin', kept, { keepPartial: true })).rejects.toThrow(/reset/)
    expect(readdirSync(dir).filter((name) => name.endsWith('.partial'))).toHaveLength(1)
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

  it('uses a distinct temp file for each download and keeps a file created during the transfer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const left = join(dir, 'left.bin')
    const right = join(dir, 'right.bin')
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let started = 0
    let bothStarted: () => void = () => {}
    const ready = new Promise<void>((resolve) => {
      bothStarted = resolve
    })
    const file = new FileApi(
      fakeClient(async () => {
        started += 1
        if (started === 2) bothStarted()
        await gate
        return { data: Buffer.from('z').toString('base64'), eof: true }
      }),
    )
    const pending = Promise.all([file.downloadTo('/remote/left.bin', left), file.downloadTo('/remote/right.bin', right)])
    await ready
    const partials = readdirSync(dir).filter((name) => name.endsWith('.partial'))
    expect(partials).toHaveLength(2)
    expect(new Set(partials).size).toBe(2)
    release()
    await pending

    const raced = join(dir, 'raced.bin')
    let injected = false
    const second = new FileApi(
      fakeClient(async () => {
        if (!injected) {
          injected = true
          writeFileSync(raced, 'other-writer')
        }
        return { data: Buffer.from('new').toString('base64'), eof: true }
      }),
    )
    await expect(second.downloadTo('/remote/raced.bin', raced)).rejects.toMatchObject({ code: 'local_exists' })
    expect(readFileSync(raced, 'utf8')).toBe('other-writer')
  })

  it('does not delete an existing directory when the final rename cannot replace it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ugreen-down-'))
    const dest = join(dir, 'out.bin')
    mkdirSync(dest)
    writeFileSync(join(dest, 'keep.txt'), 'stay')
    const file = new FileApi(fakeClient(async () => ({ data: Buffer.from('x').toString('base64'), eof: true })))
    await expect(file.downloadTo('/remote/out.bin', dest, { overwrite: true })).rejects.toBeTruthy()
    expect(readFileSync(join(dest, 'keep.txt'), 'utf8')).toBe('stay')
    expect(readdirSync(dir).filter((name) => name.endsWith('.partial'))).toEqual([])
  })
})
