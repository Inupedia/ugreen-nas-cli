/**
 * Live NAS integration tests (read-only).
 * Requires .env with UGREEN_NAS_TOKEN and UGREEN_NAS_UGLINK_ID or UGREEN_NAS_URL.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

describe.skipIf(!hasLive)('live NAS (read-only)', () => {
  const client = new UgreenNasClient({
    endpoint: endpoint!,
    token: token!,
    tls: { mode: 'strict' },
    timeoutMs: 45_000,
  })

  it('resolves endpoint and fetches OS identity', async () => {
    const result = await client.ping()
    expect(result.ok).toBe(true)
    expect(result.endpoint).toMatch(/^https:\/\//)
    expect(result.identity).toBeTruthy()
    // Never assert on token contents
  })

  it('fetches task overview', async () => {
    const overview = await client.task.overview()
    expect(overview).toBeTruthy()
  })

  it('lists storage volumes', async () => {
    const volumes = await client.storage.volumes()
    expect(volumes).toBeTruthy()
  })
})
