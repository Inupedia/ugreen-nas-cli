import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TlsMode } from '@inupedia/ugreen-nas-sdk'

export type DeviceConfig = {
  id: string
  endpoint: string
  /** Never print this. Loaded from env preferred over disk. */
  token?: string
  tlsMode?: TlsMode
}

export type CliConfig = {
  defaultDevice?: string
  devices: Record<string, DeviceConfig>
}

export function configPath(): string {
  return process.env.UGREEN_NAS_CONFIG || join(homedir(), '.config', 'ugreen-nas', 'config.json')
}

export function loadConfig(): CliConfig {
  const path = configPath()
  if (!existsSync(path)) return { devices: {} }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as CliConfig
    return { devices: raw.devices || {}, defaultDevice: raw.defaultDevice }
  } catch {
    return { devices: {} }
  }
}

export function saveConfig(config: CliConfig): void {
  const path = configPath()
  mkdirSync(dirname(path), { recursive: true })
  const safe: CliConfig = {
    defaultDevice: config.defaultDevice,
    devices: Object.fromEntries(
      Object.entries(config.devices).map(([id, d]) => [
        id,
        {
          id: d.id,
          endpoint: d.endpoint,
          // Prefer env for tokens; omit from disk by default.
          ...(d.token ? { token: d.token } : {}),
          tlsMode: d.tlsMode,
        },
      ]),
    ),
  }
  writeFileSync(path, JSON.stringify(safe, null, 2) + '\n', { mode: 0o600 })
}

export type ResolvedCredentials = {
  endpoint: string
  token: string
  tlsMode: TlsMode
  source: string
}

/**
 * Resolve credentials from env (preferred) then config.
 * Env mapping:
 * - UGREEN_NAS_URL or UGREEN_NAS_UGLINK_ID → endpoint
 * - UGREEN_NAS_TOKEN → token
 */
export function resolveCredentials(deviceId?: string): ResolvedCredentials {
  const envToken = process.env.UGREEN_NAS_TOKEN?.trim()
  const envUrl = process.env.UGREEN_NAS_URL?.trim()
  const envUglink = process.env.UGREEN_NAS_UGLINK_ID?.trim()
  const envTls = (process.env.UGREEN_NAS_TLS_MODE as TlsMode | undefined) || 'strict'

  if (envToken && (envUrl || envUglink)) {
    return {
      endpoint: envUrl || envUglink!,
      token: envToken,
      tlsMode: envTls,
      source: 'env',
    }
  }

  const cfg = loadConfig()
  const id = deviceId || cfg.defaultDevice || Object.keys(cfg.devices)[0]
  if (!id || !cfg.devices[id]) {
    throw new Error(
      'No credentials. Set UGREEN_NAS_TOKEN + UGREEN_NAS_UGLINK_ID (or UGREEN_NAS_URL), or run: ugreen-nas auth login',
    )
  }
  const device = cfg.devices[id]!
  const token = envToken || device.token
  if (!token) {
    throw new Error(`Device "${id}" has no token. Set UGREEN_NAS_TOKEN or re-login.`)
  }
  return {
    endpoint: device.endpoint,
    token,
    tlsMode: device.tlsMode || envTls,
    source: `config:${id}`,
  }
}
