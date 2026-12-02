#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { assessProbe, classifyProbe, SDK_VERSION, UgreenNasClient } from '../packages/sdk/dist/index.js'
import { gitCommit } from './report-meta.mjs'

const reads = {
  ctl: ['osUpdateStatus', 'users', 'groups', 'cpuConfig', 'fanConfig', 'beepConfig', 'ledConfig',
    'powerConfig', 'upsConfig', 'zramConfig', 'networkGeneral', 'interfaces'],
  storage: ['disks', 'pools', 'volumes', 'smart'],
  task: ['overview', 'cpu', 'gpu', 'memory', 'network', 'disk', 'volume', 'processes', 'services'],
  app: ['status', 'list'],
  docker: ['containers', 'composeProjects', 'images', 'stats'],
  download: ['list'],
}

function failure(error) {
  const code = String(error?.code ?? error?.name ?? 'unknown')
  return { state: classifyProbe(error), code: /^[a-z0-9_-]{1,60}$/i.test(code) ? code : 'unknown' }
}

async function check(profile, index) {
  const endpoint = profile.UGREEN_NAS_URL || profile.UGREEN_NAS_UGLINK_ID
  const token = profile.UGREEN_NAS_TOKEN
  if (!endpoint || !token) return { target: index, identity: { state: 'unknown', code: 'not_configured' } }
  let client
  try {
    client = new UgreenNasClient({ endpoint, token, tls: { mode: 'strict' }, timeoutMs: 15_000 })
    const { model, system_version: firmware } = await client.ctl.osIdentity()
    if (!model || !firmware) return { target: index, identity: { state: 'unknown', code: 'unexpected_identity' } }
    const probes = {}
    for (const [group, methods] of Object.entries(reads)) {
      for (const method of methods) {
        const name = `${group}.${method}`
        try {
          const result = await client[group][method]()
          probes[name] = assessProbe(name, result)
        } catch (error) { probes[name] = failure(error) }
      }
    }
    try {
      const result = await client.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_SHARED_FOLDER', limit: 1 })
      probes['file.list'] = assessProbe('file.list', result)
    } catch (error) { probes['file.list'] = failure(error) }
    return { target: index, identity: { state: 'supported', model, firmware },
      transport: client.status().relay ? 'UGREENlink' : 'direct',
      access: 'authenticated',
      permission: 'unknown',
      probes }
  } catch (error) {
    return { target: index, identity: failure(error) }
  } finally { client?.close() }
}

async function main() {
  const paths = process.argv.slice(2)
  const minimum = key => {
    const number = Number(process.env[key] ?? 1)
    if (!Number.isSafeInteger(number) || number < 1) throw new Error('Coverage thresholds must be positive integers')
    return number
  }
  const minModels = minimum('UGREEN_MATRIX_MIN_MODELS')
  const minFirmwares = minimum('UGREEN_MATRIX_MIN_FIRMWARES')
  const profiles = paths.length ? await Promise.all(paths.map(async path => parseEnv(await readFile(path, 'utf8')))) : [process.env]
  const targets = []
  for (const [index, profile] of profiles.entries()) targets.push(await check(profile, index + 1))
  const identities = targets.map(target => target.identity).filter(identity => identity.state === 'supported')
  const models = new Set(identities.map(identity => identity.model)).size
  const firmwares = new Set(identities.map(identity => identity.firmware)).size
  const combinations = new Set(identities.map(({ model, firmware }) => JSON.stringify([model, firmware]))).size
  const unknownProbes = targets.reduce((count, target) =>
    count + Object.values(target.probes ?? {}).filter(item => item.state === 'unknown').length, 0)
  const coverageMet = models >= minModels && firmwares >= minFirmwares
  const transports = [...new Set(targets.map((target) => target.transport).filter(Boolean))]
  console.log(JSON.stringify({ when: new Date().toISOString(), commit: gitCommit(), sdk: SDK_VERSION, coverage: {
    transports, permission: 'Token role is not exposed by the identity API. Authenticated reads are recorded; a role is not inferred.',
    models, firmwares, combinations, minModels, minFirmwares, coverageMet, unknownProbes,
  }, targets }, null, 2))
  if (!coverageMet || unknownProbes || identities.length !== targets.length) process.exitCode = 1
}

main().catch(error => {
  console.error(error.code ? `NAS matrix could not read a profile (${error.code})` : error.message)
  process.exitCode = 1
})
