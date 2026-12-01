import { UgreenNasClient, type TlsMode } from '@inupedia/ugreen-nas-sdk'
import { resolveCredentials } from './config.js'

export function createClient(deviceId?: string): UgreenNasClient {
  const creds = resolveCredentials(deviceId)
  return new UgreenNasClient({
    endpoint: creds.endpoint,
    token: creds.token,
    tls: { mode: creds.tlsMode as TlsMode },
    timeoutMs: Number(process.env.UGREEN_NAS_TIMEOUT_MS) || 30_000,
  })
}
