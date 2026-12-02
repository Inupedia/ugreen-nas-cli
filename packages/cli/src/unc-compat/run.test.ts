import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { isUncCompatArgv, parseUncArgv } from './args.js'

const bin = join(dirname(fileURLToPath(import.meta.url)), '../bin.ts')

function run(args: string[], env: NodeJS.ProcessEnv = {}) {
  const home = mkdtempSync(join(tmpdir(), 'ugreen-nas-compat-'))
  return spawnSync(process.execPath, ['--import', 'tsx', bin, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: home,
      UGREEN_NAS_CONFIG: join(home, 'config.json'),
      UGREEN_NAS_TOKEN: '',
      UGREEN_NAS_URL: '',
      UGREEN_NAS_UGLINK_ID: '',
      UNC_NAS_TOKEN: '',
      UNC_NAS_URL: '',
      ...env,
    },
  })
}

describe('unc-compatible argv', () => {
  it('keeps native --json commands on the commander surface', () => {
    expect(isUncCompatArgv(['file', 'ls', '/volume1/Docs', '--json'])).toBe(false)
    expect(isUncCompatArgv(['file', 'ls', '--help'])).toBe(false)
    expect(isUncCompatArgv(['ctl', 'os', 'identity', '--format=json'])).toBe(true)
    expect(isUncCompatArgv(['version'])).toBe(true)
    expect(isUncCompatArgv(['doctor', '--offline'])).toBe(true)
  })

  it('parses MCP flag forms', () => {
    const parsed = parseUncArgv(['file', 'ls', '/volume1/Docs', '--limit=20', '--stream-timeout=20', '--format=json', '--timeout=25', '-d', '1'])
    expect(parsed.positionals).toEqual(['file', 'ls', '/volume1/Docs'])
    expect(parsed.flags.get('limit')).toBe('20')
    expect(parsed.flags.get('d')).toBe('1')
    expect(parsed.timeoutSec).toBe(25)
  })

  it('prints a native version and an offline doctor report', () => {
    const version = run(['version'])
    expect(version.status).toBe(0)
    const versionJson = JSON.parse(version.stdout)
    expect(versionJson.runtime).toBe('ugreen-nas')
    expect(versionJson.success).toBe(true)

    const doctor = run(['doctor', '--offline', '--format=json'])
    expect(doctor.status).toBe(0)
    const report = JSON.parse(doctor.stdout)
    expect(report.checks.map((check: { name: string }) => check.name)).toEqual([
      'cli', 'auth', 'nas', 'firmware', 'gateway', 'components', 'methods', 'warnings',
    ])
    expect(report.checks.find((check: { name: string }) => check.name === 'auth').status).toBe('fail')
    expect(report.overall_status).toBe('unhealthy')
  })

  it('reports logged-out auth status without contacting a NAS', () => {
    const status = run(['auth', 'status', '--format=json'])
    expect(status.status).toBe(0)
    expect(JSON.parse(status.stdout)).toMatchObject({ success: true, authenticated: false })
  })
})
