import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveCredentials, saveConfig } from './config.js'

const envKeys = [
  'UGREEN_NAS_TOKEN',
  'UGREEN_NAS_UGLINK_ID',
  'UGREEN_NAS_URL',
  'UGREEN_NAS_DEVICE',
  'UGREEN_NAS_CONFIG',
] as const

function snapshotEnv(): Record<string, string | undefined> {
  return Object.fromEntries(envKeys.map((key) => [key, process.env[key]]))
}

function restoreEnv(prev: Record<string, string | undefined>): void {
  for (const key of envKeys) {
    const value = prev[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

describe('resolveCredentials', () => {
  const prev = snapshotEnv()
  let dir = ''

  afterEach(() => {
    restoreEnv(prev)
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  it('uses env credentials when no device is selected', () => {
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.test.secret'
    process.env.UGREEN_NAS_UGLINK_ID = 'testid'
    delete process.env.UGREEN_NAS_URL
    const creds = resolveCredentials()
    expect(creds.endpoint).toBe('testid')
    expect(creds.source).toBe('env')
    expect(creds.token).toBe('ugpoa_v1.test.secret')
  })

  it('does not replace an explicit device with the environment NAS', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({
      devices: {
        'nas-b': { id: 'nas-b', endpoint: 'nas-b', token: 'ugpoa_v1.device.secret' },
      },
    })
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.env.secret'
    process.env.UGREEN_NAS_UGLINK_ID = 'nas-a'
    delete process.env.UGREEN_NAS_URL
    expect(() => resolveCredentials('nas-b')).toThrow(/device_mismatch|different NAS/)
    try {
      resolveCredentials('nas-b')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('device_mismatch')
    }
  })

  it('keeps the selected device token when the env endpoint matches', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({
      devices: {
        'nas-b': { id: 'nas-b', endpoint: 'nas-b', token: 'ugpoa_v1.device.secret' },
      },
    })
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.env.secret'
    process.env.UGREEN_NAS_UGLINK_ID = 'nas-b'
    const creds = resolveCredentials('nas-b')
    expect(creds.endpoint).toBe('nas-b')
    expect(creds.token).toBe('ugpoa_v1.device.secret')
    expect(creds.source).toBe('device:nas-b')
  })

  it('refuses a stored token after the device endpoint changes', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({
      devices: {
        'nas-b': {
          id: 'nas-b',
          endpoint: 'https://nas-b.example',
          token: 'ugpoa_v1.device.secret',
          credentialEndpoint: 'nas-b',
        },
      },
    })
    delete process.env.UGREEN_NAS_TOKEN
    delete process.env.UGREEN_NAS_UGLINK_ID
    delete process.env.UGREEN_NAS_URL
    expect(() => resolveCredentials('nas-b')).toThrow(/credential_endpoint_mismatch|auth login/)
  })

  it('requires an environment token to identify the default device', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({ defaultDevice: 'nas-b', devices: { 'nas-b': { id: 'nas-b', endpoint: 'nas-b.example' } } })
    delete process.env.UGREEN_NAS_URL
    delete process.env.UGREEN_NAS_UGLINK_ID
    delete process.env.UGREEN_NAS_DEVICE
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.env.secret'
    expect(() => resolveCredentials()).toThrow(/device "nas-b" has no token/i)
    process.env.UGREEN_NAS_DEVICE = 'nas-b'
    expect(resolveCredentials().token).toBe(process.env.UGREEN_NAS_TOKEN)
  })

  it('keeps case-sensitive endpoint paths separate', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({ devices: { nas: {
      id: 'nas', endpoint: 'https://nas.example/Other', credentialEndpoint: 'https://nas.example/other',
      token: 'ugpoa_v1.stored.secret',
    } } })
    delete process.env.UGREEN_NAS_TOKEN
    delete process.env.UGREEN_NAS_URL
    delete process.env.UGREEN_NAS_UGLINK_ID
    expect(() => resolveCredentials('nas')).toThrow(/endpoint changed/)
  })

  it('refuses a missing device instead of falling back to env', () => {
    dir = mkdtempSync(join(tmpdir(), 'ugreen-cfg-'))
    process.env.UGREEN_NAS_CONFIG = join(dir, 'config.json')
    saveConfig({ devices: {} })
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.env.secret'
    process.env.UGREEN_NAS_UGLINK_ID = 'nas-a'
    expect(() => resolveCredentials('nas-b')).toThrow(/device_not_found|not in the config/)
  })
})
