import { UgreenNasClient, type TlsMode } from '@inupedia/ugreen-nas-sdk'
import { resolveCredentials } from './config.js'
import { CLI_USER_AGENT } from './version.js'

function boundedInteger(name: string, min: number, max: number): number | undefined {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return undefined
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) return undefined
  return value
}

export function createClient(deviceId?: string): UgreenNasClient {
  const creds = resolveCredentials(deviceId)
  return new UgreenNasClient({
    endpoint: creds.endpoint,
    token: creds.token,
    tls: { mode: creds.tlsMode as TlsMode },
    userAgent: CLI_USER_AGENT,
    timeoutMs: boundedInteger('UGREEN_NAS_TIMEOUT_MS', 1, 3_600_000) ?? 30_000,
    maxConcurrent: boundedInteger('UGREEN_NAS_MAX_CONCURRENT', 1, 32),
    retry: boundedInteger('UGREEN_NAS_RETRY', 0, 3),
  })
}
