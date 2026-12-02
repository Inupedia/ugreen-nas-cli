import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeEndpoint, OpenCLIError, type TlsMode } from '@inupedia/ugreen-nas-sdk'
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
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as CliConfig
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (raw.devices !== undefined && (!raw.devices || typeof raw.devices !== 'object' || Array.isArray(raw.devices))) ||
        (raw.defaultDevice !== undefined && typeof raw.defaultDevice !== 'string')) throw new Error()
    const devices: CliConfig['devices'] = Object.create(null)
    for (const [id, device] of Object.entries(raw.devices ?? {})) {
      if (!device || typeof device.endpoint !== 'string' || !device.endpoint.trim() ||
          (device.token !== undefined && typeof device.token !== 'string') ||
          (device.credentialEndpoint !== undefined && typeof device.credentialEndpoint !== 'string')) throw new Error()
      devices[id] = { ...device, id }
    }
    return { devices, defaultDevice: raw.defaultDevice }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { devices: Object.create(null) }
    throw new OpenCLIError('Cannot read device config. Check UGREEN_NAS_CONFIG or restore a valid config file.', { code: 'invalid_config' })
  }
}

export function saveConfig(config: CliConfig): void {
  const path = configPath()
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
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
  const temp = join(dirname(path), `.ugreen-nas-${randomUUID()}.tmp`)
  try {
    writeFileSync(temp, JSON.stringify(safe, null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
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

export function sameEndpoint(left: string, right: string): boolean {
  return normalizeEndpoint(left) === normalizeEndpoint(right)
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
  if (!deviceId && envToken && envUrl) {
    return { endpoint: envUrl, token: envToken, tlsMode: envTls, source: 'env' }
  }

  const cfg = loadConfig()
  const id = deviceId || cfg.defaultDevice || Object.keys(cfg.devices)[0]
  const device = id && cfg.devices[id]
  if (!device) {
    throw new OpenCLIError(
      deviceId ? `Device "${deviceId}" is not in the config.`
        : 'No credentials. Set UGREEN_NAS_TOKEN + UGREEN_NAS_UGLINK_ID (or UGREEN_NAS_URL), or run: ugreen-nas auth login',
      { code: deviceId ? 'device_not_found' : 'not_configured' },
    )
  }
  const envBound = Boolean(envUrl) && sameEndpoint(envUrl, device.endpoint)
  if (deviceId && envUrl && !envBound) {
    throw new OpenCLIError(
      `--device ${deviceId} is selected, but the environment points at a different NAS. Unset UGREEN_NAS_URL / UGREEN_NAS_UGLINK_ID for this command.`,
      { code: 'device_mismatch' },
    )
  }
  if (device.credentialEndpoint && !sameEndpoint(device.credentialEndpoint, device.endpoint)) {
    throw new OpenCLIError(
      `Device "${id}" endpoint changed after its token was stored. Run auth login again.`,
      { code: 'credential_endpoint_mismatch' },
    )
  }
  const token = device.token || keychainGet(credentialAccount(id, device.endpoint)) ||
    (!device.credentialEndpoint ? keychainGet(id) : undefined) ||
    (envBound || (!envUrl && envDevice === id) ? envToken : undefined)
  if (!token) {
    throw new OpenCLIError(`Device "${id}" has no token. Run auth login or bind UGREEN_NAS_TOKEN to this device.`, {
      code: 'device_token_missing',
    })
  }
  return { endpoint: device.endpoint, token, tlsMode: device.tlsMode || envTls,
    source: deviceId ? `device:${id}` : `config:${id}` }
}
