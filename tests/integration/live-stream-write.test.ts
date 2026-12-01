/**
 * Live streaming + isolated write tests.
 * Writes only under /home/<user>/ugreen-nas-sdk-test-* and always forever-delete.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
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
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = value
  }
}

loadDotEnv()

const token = process.env.UGREEN_NAS_TOKEN
const endpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
const hasLive = Boolean(token && endpoint)

const createdPaths: string[] = []

describe.skipIf(!hasLive)('live stream + isolated write', () => {
  const client = new UgreenNasClient({
    endpoint: endpoint!,
    token: token!,
    tls: { mode: 'strict' },
    timeoutMs: 60_000,
  })

  afterAll(async () => {
    for (const path of createdPaths.reverse()) {
      try {
        await client.file.remove(path, { forever: true, confirm: true })
      } catch {
        /* best-effort cleanup */
      }
    }
  })

  it('streams title search to completion', async () => {
    const shared = await client.file.list(undefined, {
      root_type: 'ROOT_FOLDER_TYPE_SHARED_FOLDER',
      page: 1,
      limit: 5,
    })
    const files = (shared as { data?: { file_list?: { files?: { path?: string }[] } } })?.data?.file_list
      ?.files
    const path = files?.[0]?.path
    expect(path).toBeTruthy()
    const messages = await client.search.titleStream(
      {
        query: 'a',
        search_paths: [path!],
        include_subdirectories: true,
        max_result_count: 5,
      },
      45_000,
    )
    expect(messages.length).toBeGreaterThan(0)
    const last = messages[messages.length - 1]!
    expect(String(last.status || '')).toMatch(/COMPLETED|SUCCESS|DONE|TASK_STATUS_/i)
  })

  it('creates, writes, reads, and forever-deletes only the test directory', async () => {
    const personal = await client.file.list(undefined, {
      root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER',
      page: 1,
      limit: 20,
    })
    const entries =
      (personal as { data?: { file_list?: { files?: { path?: string; file_type?: number }[] } } })?.data
        ?.file_list?.files || []
    // Prefer a directory under /home (file_type 1 typically means directory in UGOS)
    const homeDir =
      entries.find((f) => f.path?.startsWith('/home/') && (f.file_type === 1 || f.path?.includes('Others')))
        ?.path || entries.find((f) => f.path?.startsWith('/home/'))?.path
    expect(homeDir).toBeTruthy()

    // Clean leftover dirs from prior failed runs
    const listing = await client.file.list(homeDir!, { page: 1, limit: 100 })
    const kids =
      (listing as { data?: { file_list?: { files?: { path?: string; name?: string }[] } } })?.data?.file_list
        ?.files || []
    for (const kid of kids) {
      if (kid.name?.startsWith('ugreen-nas-sdk-test-') && kid.path) {
        try {
          await client.file.remove(kid.path, { forever: true, confirm: true })
        } catch {
          /* ignore */
        }
      }
    }

    const stamp = `ugreen-nas-sdk-test-${Date.now()}`
    const dir = `${homeDir!.replace(/\/$/, '')}/${stamp}`
    await client.file.mkdir(dir)
    createdPaths.push(dir)

    const file = `${dir}/hello.txt`
    const payload = 'hello-from-sdk-isolated-write'
    const written = await client.file.writeOrCreate(file, payload)
    createdPaths.push(file)
    expect(written.result).toBeTruthy()

    const bytes = await client.file.readBytes(file)
    expect(bytes.toString('utf8')).toBe(payload)

    await client.file.remove(file, { forever: true, confirm: true })
    createdPaths.pop()
    await client.file.remove(dir, { forever: true, confirm: true })
    createdPaths.pop()
  })

  it('multipart uploads a small file and reads it back', async () => {
    const personal = await client.file.list(undefined, {
      root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER',
      page: 1,
      limit: 20,
    })
    const entries =
      (personal as { data?: { file_list?: { files?: { path?: string; file_type?: number; name?: string }[] } } })?.data
        ?.file_list?.files || []
    const homeDir =
      entries.find((f) => f.path?.startsWith('/home/') && (f.file_type === 1 || /Others/i.test(f.name || '')))
        ?.path || entries.find((f) => f.path?.startsWith('/home/'))?.path
    expect(homeDir).toBeTruthy()

    const stamp = `ugreen-nas-sdk-test-${Date.now()}`
    const dir = `${homeDir!.replace(/\/$/, '')}/${stamp}`
    await client.file.mkdir(dir)
    createdPaths.push(dir)
    const file = `${dir}/upload.bin`
    const payload = Buffer.from(`multipart-${stamp}`)
    await client.file.upload(file, payload, { onConflict: 'replace', confirm: true })
    createdPaths.push(file)
    const bytes = await client.file.readBytes(file)
    expect(bytes.equals(payload)).toBe(true)
    await client.file.remove(file, { forever: true, confirm: true })
    createdPaths.pop()
    await client.file.remove(dir, { forever: true, confirm: true })
    createdPaths.pop()
  })
})

