import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { OpenCLIError, type TlsMode } from '@inupedia/ugreen-nas-sdk'
import { credentialAccount, keychainGet } from './credentials.js'

export type DeviceConfig = {
  id: string
  endpoint: string
  /** Never print this. Loaded from env preferred over disk. */
  token?: string
  tlsMode?: TlsMode
  /** Endpoint the stored token was verified against. A later address change must not reuse it. */
  credentialEndpoint?: string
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
          ...(d.credentialEndpoint ? { credentialEndpoint: d.credentialEndpoint } : {}),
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

function envEndpoint(): string {
  return process.env.UGREEN_NAS_URL?.trim() || process.env.UGREEN_NAS_UGLINK_ID?.trim() || ''
}

function sameEndpoint(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase()
}

/**
 * Resolve the endpoint and token for one request.
 *
 * With no `--device`, env (URL or UGREENlink id + token) is an implicit session.
 * With `--device`, only that profile's endpoint is used. A different env endpoint
 * is `device_mismatch` and is never followed. The device token (config, then
 * keychain) wins. An env token fills a missing device token only when the env
 * endpoint is that device, or `UGREEN_NAS_DEVICE` names it.
 */
export function resolveCredentials(deviceId?: string): ResolvedCredentials {
  const envToken = process.env.UGREEN_NAS_TOKEN?.trim()
  const envUrl = envEndpoint()
  const envDevice = process.env.UGREEN_NAS_DEVICE?.trim()
  const envTls = (process.env.UGREEN_NAS_TLS_MODE as TlsMode | undefined) || 'strict'
  const cfg = loadConfig()

  if (deviceId) {
    const device = cfg.devices[deviceId]
    if (!device) {
      throw new OpenCLIError(
        `Device "${deviceId}" is not in the config. Refusing to use another device or the environment endpoint.`,
        { code: 'device_not_found' },
      )
    }
    if (envUrl && !sameEndpoint(envUrl, device.endpoint)) {
      throw new OpenCLIError(
        `--device ${deviceId} is bound to ${device.endpoint}, but the environment points at a different NAS. Unset UGREEN_NAS_URL / UGREEN_NAS_UGLINK_ID for this command.`,
        { code: 'device_mismatch' },
      )
    }
    if (device.credentialEndpoint && !sameEndpoint(device.credentialEndpoint, device.endpoint)) {
      throw new OpenCLIError(
        `Device "${deviceId}" endpoint changed after its token was stored. Run auth login again so the token is verified for ${device.endpoint}.`,
        { code: 'credential_endpoint_mismatch' },
      )
    }
    let token = device.token
    if (!token) token = keychainGet(credentialAccount(deviceId, device.endpoint))
    if (!token && !device.credentialEndpoint) token = keychainGet(deviceId)
    const envBound = Boolean(envUrl) && sameEndpoint(envUrl, device.endpoint)
    if (!token && envToken && (envBound || envDevice === deviceId)) token = envToken
    if (!token) {
      throw new OpenCLIError(
        `Device "${deviceId}" has no token. Save it to the keychain, the device profile, or set UGREEN_NAS_TOKEN only when it is bound to this device.`,
        { code: 'device_token_missing' },
      )
    }
    return {
      endpoint: device.endpoint,
      token,
      tlsMode: device.tlsMode || envTls,
      source: `device:${deviceId}`,
    }
  }

  if (envToken && envUrl) {
    return {
      endpoint: envUrl,
      token: envToken,
      tlsMode: envTls,
      source: 'env',
    }
  }

  const id = cfg.defaultDevice || Object.keys(cfg.devices)[0]
  if (!id || !cfg.devices[id]) {
    throw new OpenCLIError(
      'No credentials. Set UGREEN_NAS_TOKEN + UGREEN_NAS_UGLINK_ID (or UGREEN_NAS_URL), or run: ugreen-nas auth login',
      { code: 'not_configured' },
    )
  }
  const device = cfg.devices[id]!
  if (device.credentialEndpoint && !sameEndpoint(device.credentialEndpoint, device.endpoint)) {
    throw new OpenCLIError(
      `Device "${id}" endpoint changed after its token was stored. Run auth login again.`,
      { code: 'credential_endpoint_mismatch' },
    )
  }
  const token =
    device.token ||
    keychainGet(credentialAccount(id, device.endpoint)) ||
    (!device.credentialEndpoint ? keychainGet(id) : undefined) ||
    envToken
  if (!token) {
    throw new OpenCLIError(`Device "${id}" has no token. Set UGREEN_NAS_TOKEN or re-login.`, {
      code: 'device_token_missing',
    })
  }
  return {
    endpoint: device.endpoint,
    token,
    tlsMode: device.tlsMode || envTls,
    source: `config:${id}`,
  }
}
