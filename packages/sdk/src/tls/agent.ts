/**
 * TLS policy for OpenCLI connections.
 *
 * Default is certificate verification enabled (rejectUnauthorized: true).
 * Self-signed LAN devices can use TOFU pinning instead of disabling TLS checks.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import http from 'node:http'
import https from 'node:https'
import type { Agent as HttpsAgent } from 'node:https'
import type { PeerCertificate } from 'node:tls'
import { OpenCLIError } from '../errors.js'

export type TlsMode = 'strict' | 'tofu' | 'insecure'

export type TlsOptions = {
  mode?: TlsMode
  /** Override pin store path (JSON map of host -> sha256 fingerprint). */
  pinStorePath?: string
}

type PinStore = Record<string, { fingerprintSha256: string; firstSeen: string }>

function defaultPinStorePath(): string {
  return join(homedir(), '.config', 'ugreen-nas', 'tls-pins.json')
}

function loadPins(path: string): PinStore {
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as PinStore
  } catch {
    return {}
  }
}

function savePins(path: string, store: PinStore): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(store, null, 2) + '\n', { mode: 0o600 })
}

function fingerprint(cert: PeerCertificate): string {
  const raw = cert.raw
  return createHash('sha256').update(raw).digest('hex')
}

export function createAgents(options: TlsOptions = {}): {
  httpAgent: http.Agent
  httpsAgent: HttpsAgent
  rejectUnauthorized: boolean
  mode: TlsMode
} {
  const mode: TlsMode = options.mode ?? 'strict'
  const pinPath = options.pinStorePath ?? defaultPinStorePath()

  if (mode === 'insecure') {
    // Explicit opt-in only — not used for compatibility by default.
    return {
      httpAgent: new http.Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4 }),
      httpsAgent: new https.Agent({
        keepAlive: true,
        maxSockets: 8,
        maxFreeSockets: 4,
        rejectUnauthorized: false,
      }),
      rejectUnauthorized: false,
      mode,
    }
  }

  if (mode === 'strict') {
    return {
      httpAgent: new http.Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4 }),
      httpsAgent: new https.Agent({
        keepAlive: true,
        maxSockets: 8,
        maxFreeSockets: 4,
        rejectUnauthorized: true,
      }),
      rejectUnauthorized: true,
      mode,
    }
  }

  // TOFU: accept first-seen cert per host, pin fingerprint thereafter.
  const httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: 8,
    maxFreeSockets: 4,
    rejectUnauthorized: false,
    checkServerIdentity: (host, cert) => {
      const fp = fingerprint(cert)
      const store = loadPins(pinPath)
      const key = host.toLowerCase()
      const existing = store[key]
      if (!existing) {
        store[key] = { fingerprintSha256: fp, firstSeen: new Date().toISOString() }
        savePins(pinPath, store)
        return undefined
      }
      if (existing.fingerprintSha256 !== fp) {
        return Object.assign(
          new OpenCLIError(
            `TLS certificate for ${host} changed (TOFU pin mismatch). Remove the pin to trust the new cert.`,
            { code: 'tls_pin_mismatch' },
          ),
          { reason: 'ERR_TLS_PIN_MISMATCH' },
        ) as Error & { reason?: string }
      }
      return undefined
    },
  })

  return {
    httpAgent: new http.Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4 }),
    httpsAgent,
    rejectUnauthorized: false,
    mode,
  }
}
