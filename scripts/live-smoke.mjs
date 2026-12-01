#!/usr/bin/env node
/**
 * Read-only live smoke without printing secrets.
 * Usage: node --env-file=.env scripts/live-smoke.mjs
 */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function redact(s) {
  return String(s).replace(/ugpoa_v1\.[^\s"']+/g, 'ugpoa_v1.[REDACTED]').replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
}

const token = process.env.UGREEN_NAS_TOKEN
const endpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
if (!token || !endpoint) {
  console.error('Missing UGREEN_NAS_TOKEN and UGREEN_NAS_UGLINK_ID/URL')
  process.exit(2)
}

const { UgreenNasClient } = await import('../packages/sdk/dist/index.js')
const client = new UgreenNasClient({
  endpoint,
  token,
  tls: { mode: process.env.UGREEN_NAS_TLS_MODE || 'strict' },
  timeoutMs: 45_000,
})

const report = { when: new Date().toISOString(), tlsMode: client.tlsMode, results: {} }

try {
  const ping = await client.ping()
  report.results.ping = {
    ok: ping.ok,
    probe: ping.probe,
    endpointHost: new URL(ping.endpoint).host.replace(/^[^.]+\./, '*.'), // redact first label
    identityKeys: Object.keys(ping.identity || {}),
  }
} catch (e) {
  report.results.ping = { ok: false, error: redact(e.message), code: e.code }
}

for (const [name, fn] of [
  ['overview', () => client.task.overview()],
  ['volumes', () => client.storage.volumes()],
  ['disks', () => client.storage.disks()],
  ['app.list', () => client.app.list({ inst_only: true })],
  ['app.status', () => client.app.status()],
  ['docker.containers', () => client.docker.containers()],
  ['file.shared', () => client.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_SHARED_FOLDER', page: 1, limit: 20 })],
  ['ctl.network', () => client.ctl.networkGeneral()],
]) {
  try {
    const value = await fn()
    report.results[name] = { ok: true, topKeys: Object.keys(value || {}).slice(0, 8) }
  } catch (e) {
    report.results[name] = { ok: false, error: redact(e.message), code: e.code }
  }
}

// Prove no unc dependency in PATH
const which = spawnSync('which', ['unc'], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } })
report.uncAbsentFromMinimalPath = which.status !== 0

console.log(JSON.stringify(report, null, 2))
const failed = Object.values(report.results).some((r) => !r.ok)
process.exit(failed ? 1 : 0)
