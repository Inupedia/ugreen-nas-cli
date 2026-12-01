#!/usr/bin/env node
/**
 * Differential smoke: official unc (dev baseline) vs self-built SDK.
 * Never prints tokens. Requires UGREEN_NAS_TOKEN + UGREEN_NAS_UGLINK_ID and unc on PATH.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UgreenNasClient, redactValue } from '../packages/sdk/dist/index.js'

function redact(s) {
  return String(s)
    .replace(/ugpoa_v1\.[^\s"']+/g, 'ugpoa_v1.[REDACTED]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
}

const token = process.env.UGREEN_NAS_TOKEN
const uglink = process.env.UGREEN_NAS_UGLINK_ID
if (!token || !uglink) {
  console.error('Need UGREEN_NAS_TOKEN and UGREEN_NAS_UGLINK_ID')
  process.exit(2)
}

const uncBin = process.env.UGREEN_UNC_PATH || 'unc'
const home = mkdtempSync(join(tmpdir(), 'ugreen-unc-diff-'))
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  UNC_NAS_TOKEN: token,
}

function unc(args) {
  const r = spawnSync(uncBin, args, { encoding: 'utf8', env, timeout: 45_000 })
  return {
    status: r.status,
    stdout: redact(r.stdout || ''),
    stderr: redact(r.stderr || ''),
  }
}

function findField(value, name, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 5) return undefined
  if (Object.prototype.hasOwnProperty.call(value, name) && value[name] != null && value[name] !== '') return value[name]
  for (const child of Object.values(value)) {
    const found = findField(child, name, depth + 1)
    if (found !== undefined) return found
  }
  return undefined
}

function parseJson(text) {
  const i = text.indexOf('{')
  if (i < 0) return null
  try {
    return JSON.parse(text.slice(i))
  } catch {
    return null
  }
}

const report = { when: new Date().toISOString(), cases: [] }

try {
  const login = unc(['auth', 'login', '--force', '--uglink-id', uglink, '--timeout=20', '--format=json'])
  const loginJson = parseJson(login.stdout)
  report.uncLogin = { ok: Boolean(loginJson?.success), status: login.status }

  const client = new UgreenNasClient({
    endpoint: uglink,
    token,
    tls: { mode: 'strict' },
    timeoutMs: 45_000,
  })

  const cases = [
    {
      name: 'os_identity',
      uncArgs: ['ctl', 'os', 'identity', '--format=json', '--timeout=20'],
      sdk: () => client.ctl.osIdentity(),
      compare: (u, s) => {
        const uncModel = findField(u, 'model')
        const uncVersion = findField(u, 'system_version')
        const modelEqual = uncModel != null && s?.model != null && String(uncModel) === String(s.model)
        const versionEqual = uncVersion != null && s?.system_version != null && String(uncVersion) === String(s.system_version)
        return {
          uncSuccess: Boolean(u?.success),
          modelEqual,
          versionEqual,
          aligned: Boolean(modelEqual && versionEqual),
        }
      },
    },
    {
      name: 'storage_volumes',
      uncArgs: ['storage', 'volume', 'ls', '--format=json', '--timeout=20'],
      sdk: () => client.storage.volumes(),
      compare: (u, s) => {
        const uncVolumes = findField(u, 'volumes')
        const sdkVolumes = s?.volumes
        const bothArrays = Array.isArray(uncVolumes) && Array.isArray(sdkVolumes)
        return {
          uncSuccess: Boolean(u?.success),
          uncCount: bothArrays ? uncVolumes.length : undefined,
          sdkCount: Array.isArray(sdkVolumes) ? sdkVolumes.length : undefined,
          aligned: bothArrays ? uncVolumes.length === sdkVolumes.length : false,
        }
      },
    },
    {
      name: 'task_overview',
      uncArgs: ['taskmgr', 'overview', '--format=json', '--timeout=20'],
      sdk: () => client.task.overview(),
      compare: (u, s) => {
        const uncCpu = findField(u, 'cpu_used_percent')
        const sdkCpu = s?.cpu_used_percent
        return {
          uncSuccess: Boolean(u?.success),
          cpuShape: typeof uncCpu === 'number' && typeof sdkCpu === 'number',
          aligned: typeof uncCpu === 'number' && typeof sdkCpu === 'number',
        }
      },
    },
    {
      name: 'docker_ps',
      uncArgs: ['docker', 'ps', '--format=json', '--timeout=25'],
      sdk: () => client.docker.containers(),
      compare: (u, s) => ({
        uncSuccess: Boolean(u?.success),
        sdkOk: Boolean(s),
        aligned: Boolean((u?.success || u) && s),
      }),
    },
  ]

  for (const c of cases) {
    const uRaw = unc(c.uncArgs)
    const uJson = parseJson(uRaw.stdout)
    let sJson = null
    let sdkError = null
    try {
      sJson = await c.sdk()
    } catch (e) {
      sdkError = { code: e.code, message: redact(e.message) }
    }
    const comparison = c.compare(uJson, sJson)
    report.cases.push({
      name: c.name,
      uncExit: uRaw.status,
      sdkError,
      ...comparison,
    })
  }
} finally {
  try {
    rmSync(home, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

const safe = redactValue(report)
console.log(JSON.stringify(safe, null, 2))
const failed = report.cases.some((c) => !c.aligned)
process.exit(failed ? 1 : 0)
