import { UgreenNasClient, type TlsMode } from '@inupedia/ugreen-nas-sdk'
import { resolveCredentials } from './config.js'
import { CLI_USER_AGENT } from './version.js'

export function createClient(deviceId?: string): UgreenNasClient {
  const creds = resolveCredentials(deviceId)
  return new UgreenNasClient({
    endpoint: creds.endpoint,
    token: creds.token,
    tls: { mode: creds.tlsMode as TlsMode },
    userAgent: CLI_USER_AGENT,
    timeoutMs: Number(process.env.UGREEN_NAS_TIMEOUT_MS) || 30_000,
  })
}
