import { isIP } from 'node:net'
/**
 * TLS policy for OpenCLI connections.
 *
 * strict: CA verification (default). The token is only written after the handshake succeeds.
 * tofu: fingerprint pin checked inside createConnection, before the socket is handed to HTTP.
 *       Node does not call checkServerIdentity when rejectUnauthorized is false, so pinning
 *       cannot live there.
 * insecure: explicit opt-in that skips verification.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import type { Agent as HttpsAgent } from 'node:https'
import type { ConnectionOptions, PeerCertificate, TLSSocket } from 'node:tls'
import { OpenCLIError } from '../errors.js'

export type TlsMode = 'strict' | 'tofu' | 'insecure'

export type TlsOptions = {
  mode?: TlsMode
  /** Override pin store path (JSON map of host -> sha256 fingerprint). */
  pinStorePath?: string
}

type PinStore = Record<string, { fingerprintSha256: string; firstSeen: string }>

export function defaultPinStorePath(): string {
  return join(homedir(), '.config', 'ugreen-nas', 'tls-pins.json')
}

export function fingerprintCertificate(cert: PeerCertificate | { raw?: Buffer }): string {
  if (!cert.raw || cert.raw.length === 0) {
    throw new OpenCLIError('TLS peer certificate is missing', { code: 'tls_pin_mismatch' })
  }
  return createHash('sha256').update(cert.raw).digest('hex')
}

export function loadPinStore(path: string): PinStore {
  if (!existsSync(path)) return {}
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new OpenCLIError(`Cannot read the TLS pin store at ${path}. Refusing to trust a new certificate.`, {
      code: 'tls_pin_unreadable',
      cause: error,
    })
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('pin store is not an object')
    }
    return parsed as PinStore
  } catch (error) {
    if (error instanceof OpenCLIError) throw error
    throw new OpenCLIError(
      `TLS pin store at ${path} is damaged. Refusing to trust a new certificate. Repair the file or delete it explicitly.`,
      { code: 'tls_pin_corrupt', cause: error },
    )
  }
}

function savePins(path: string, store: PinStore): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(store, null, 2) + '\n', { mode: 0o600 })
}

/** Accept the first fingerprint for a host; reject any later change. */
export function evaluatePin(host: string, fingerprintSha256: string, store: PinStore, persist?: (next: PinStore) => void): void {
  const key = host.toLowerCase()
  const existing = store[key]
  if (!existing) {
    store[key] = { fingerprintSha256, firstSeen: new Date().toISOString() }
    persist?.(store)
    return
  }
  if (existing.fingerprintSha256 !== fingerprintSha256) {
    throw new OpenCLIError(
      `TLS certificate for ${host} changed (TOFU pin mismatch). Remove the pin before trusting a new certificate.`,
      { code: 'tls_pin_mismatch' },
    )
  }
}

function createTofuAgent(pinPath: string): HttpsAgent {
  const agent = new https.Agent({
    keepAlive: true,
    maxSockets: 8,
    maxFreeSockets: 4,
    rejectUnauthorized: false,
  })
  agent.createConnection = (options, callback) => {
    const opts = options as ConnectionOptions
    const host = String(opts.servername || opts.host || '')
    let settled = false
    const finish = (error: Error | null, socket?: TLSSocket) => {
      if (settled) return
      settled = true
      callback?.(error, socket as unknown as Parameters<NonNullable<typeof callback>>[1])
    }
    const socket = tls.connect({
      ...opts,
      rejectUnauthorized: false,
      servername: isIP(host) ? undefined : host || undefined,
    })
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate()
        const fp = fingerprintCertificate(cert)
        const store = loadPinStore(pinPath)
        evaluatePin(host || 'unknown', fp, store, (next) => savePins(pinPath, next))
        finish(null, socket)
      } catch (error) {
        socket.destroy()
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    })
    socket.once('error', (error) => {
      if (!socket.authorized && !settled) finish(error)
    })
    return undefined as unknown as ReturnType<HttpsAgent['createConnection']>
  }
  return agent
}

export function createAgents(options: TlsOptions = {}): {
  httpAgent: http.Agent
  httpsAgent: HttpsAgent
  rejectUnauthorized: boolean
  mode: TlsMode
} {
  const mode: TlsMode = options.mode ?? 'strict'
  const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4 })

  if (mode === 'insecure') {
    return {
      httpAgent,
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

  if (mode === 'tofu') {
    return {
      httpAgent,
      httpsAgent: createTofuAgent(options.pinStorePath ?? defaultPinStorePath()),
      rejectUnauthorized: false,
      mode,
    }
  }

  return {
    httpAgent,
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
