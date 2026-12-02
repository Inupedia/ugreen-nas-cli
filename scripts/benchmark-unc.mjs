#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { SDK_VERSION, UgreenNasClient } from '../packages/sdk/dist/index.js'
import { gitCommit } from './report-meta.mjs'

const run = promisify(execFile)
const mib = 1024 ** 2
const args = process.argv.slice(2)
const token = process.env.UGREEN_NAS_TOKEN
const configuredEndpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
const binary = process.env.UGREEN_UNC_PATH || 'unc'
const script = fileURLToPath(import.meta.url)
const cliBin = join(script, '../../packages/cli/dist/bin.js')

function readIdentity(client, timeoutMs) {
  return client.rpc.call('ctlserv.Internal', 'GetOsIdentity', {}, { retry: 0, signal: AbortSignal.timeout(timeoutMs) })
}

function integer(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer in [${min}, ${max}]`)
  }
  return value
}

function clientFor(endpoint, { timeoutMs, maxConcurrent, retry = 0 }) {
  return new UgreenNasClient({ endpoint, token, tls: { mode: 'strict' }, timeoutMs, maxConcurrent, retry })
}

function errorCode(error) {
  const code = String(error?.code ?? error?.name ?? 'unknown')
  return /^[a-z0-9_-]{1,60}$/i.test(code) ? code : 'unknown'
}

function deadlineSeconds(timeoutMs) {
  return Math.max(1, Math.ceil(timeoutMs / 1000))
}

function uncProcess(command, endpoint, timeoutMs, options = {}) {
  return run(binary, [...command, '--format=json', `--timeout=${deadlineSeconds(timeoutMs)}`], {
    timeout: timeoutMs + 5_000,
    maxBuffer: 4 * mib,
    env: { ...process.env, UNC_NAS_URL: endpoint, UNC_NAS_TOKEN: token },
    ...options,
  })
}

function cliProcess(command, endpoint, timeoutMs, concurrency) {
  return run(process.execPath, [cliBin, ...command, '--json'], {
    timeout: timeoutMs + 5_000,
    maxBuffer: 4 * mib,
    env: {
      ...process.env,
      UGREEN_NAS_URL: endpoint,
      UGREEN_NAS_TOKEN: token,
      UGREEN_NAS_TIMEOUT_MS: String(timeoutMs),
      UGREEN_NAS_MAX_CONCURRENT: String(concurrency),
      UGREEN_NAS_RETRY: '0',
    },
  })
}

function uncPayload(result) {
  const payload = JSON.parse(result.stdout)
  if (payload.success !== true) throw new Error('unc command was unsuccessful')
  return payload
}

async function unc(command, endpoint, timeoutMs) {
  return uncPayload(await uncProcess(command, endpoint, timeoutMs))
}

async function ownCli(command, endpoint, timeoutMs, concurrency) {
  const result = await cliProcess(command, endpoint, timeoutMs, concurrency)
  return JSON.parse(result.stdout)
}

function identity(value) {
  if (!value || typeof value !== 'object') return undefined
  if (typeof value.model === 'string' && typeof value.system_version === 'string') {
    return { model: value.model, firmware: value.system_version }
  }
  for (const child of Object.values(value)) {
    const found = identity(child)
    if (found) return found
  }
}

async function batch(count, concurrency, operation) {
  let sequence = 0
  const times = []
  const failures = {}
  const start = performance.now()
  const deadline = start + Math.max(60_000, count * 1000)
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (sequence < count && performance.now() < deadline) {
      sequence++
      const began = performance.now()
      try {
        await operation()
        times.push(performance.now() - began)
      } catch (error) {
        const code = errorCode(error)
        failures[code] = (failures[code] ?? 0) + 1
      }
    }
  }))
  const elapsed = performance.now() - start
  times.sort((a, b) => a - b)
  const percentile = p => times.length ? Math.round(times[Math.ceil(times.length * p) - 1] * 100) / 100 : null
  const attempted = sequence
  const failureCount = Object.values(failures).reduce((sum, value) => sum + value, 0)
  const timeoutCount = (failures.timeout ?? 0) + (failures.aborted ?? 0)
  return {
    requests: count, attempted, unattempted: count - sequence, concurrency, successes: times.length, failures,
    failureRate: attempted ? +(failureCount / attempted).toFixed(3) : null,
    timeoutRate: attempted ? +(timeoutCount / attempted).toFixed(3) : null,
    elapsedSeconds: +(elapsed / 1000).toFixed(3),
    requestsPerSecond: +(times.length * 1000 / elapsed).toFixed(2),
    p50Ms: percentile(0.5), p95Ms: percentile(0.95),
  }
}

async function durationProbe(seconds, operation) {
  const start = performance.now()
  let count = 0
  const failures = {}
  while (performance.now() - start < seconds * 1000) {
    try { await operation() } catch (error) {
      const code = errorCode(error)
      failures[code] = (failures[code] ?? 0) + 1
    }
    count++
    const remaining = seconds * 1000 - (performance.now() - start)
    if (remaining > 0) await delay(Math.min(1000, remaining))
  }
  return { requests: count, failures, elapsedSeconds: +((performance.now() - start) / 1000).toFixed(3) }
}

async function fileHash(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function mibOf(bytes) {
  return bytes ? +(bytes / mib).toFixed(2) : null
}

async function transfer(backend, direction, endpoint, local, remote, bytes) {
  const started = performance.now()
  const command = direction === 'upload'
    ? ['file', 'upload', local, remote, '--verify', '--on-conflict=skip', '--stream-timeout=600']
    : ['file', 'download', remote, local, '--stream-timeout=600']
  const common = { timeout: 620_000, env: { ...process.env, UNC_NAS_URL: endpoint, UNC_NAS_TOKEN: token } }
  const child = backend === 'sdk'
    ? run(process.execPath, [script, '--sdk-transfer', direction, local, remote], common)
    : uncProcess(command, endpoint, 600_000, common)
  let peakRss = 0
  let pending
  const timer = process.platform === 'win32' ? undefined : setInterval(() => {
    if (pending || !child.child?.pid) return
    pending = run('ps', ['-o', 'rss=', '-p', String(child.child.pid)], { timeout: 1000 })
      .then(({ stdout }) => { peakRss = Math.max(peakRss, (Number(stdout.trim()) || 0) * 1024) }, () => {})
      .finally(() => { pending = undefined })
  }, 100)
  try {
    const result = await child
    const seconds = (performance.now() - started) / 1000
    clearInterval(timer)
    await pending
    if (backend === 'unc') uncPayload(result)
    const sdk = backend === 'sdk' ? JSON.parse(result.stdout) : null
    const peak = sdk ? sdk.maxRss * 1024 : peakRss
    const idle = sdk?.idleRss ?? null
    return {
      bytes,
      chunkBytes: Number(process.env.UGREEN_BENCH_CHUNK_BYTES) || null,
      seconds: +seconds.toFixed(3),
      mibPerSecond: +(bytes / mib / seconds).toFixed(2),
      peakRssMiB: peak ? +(peak / mib).toFixed(2) : null,
      idleRssMiB: mibOf(idle),
      addedRssMiB: sdk && idle != null && peak ? +((peak - idle) / mib).toFixed(2) : null,
      memorySample: backend === 'sdk' ? 'process.resourceUsage maxRSS minus RSS after connect' : 'ps rss sample, includes the whole process',
    }
  } finally {
    clearInterval(timer)
    await pending
  }
}

async function fileBench(client, endpoint, bytes) {
  const scratch = await mkdtemp(join(tmpdir(), 'ugreen-benchmark-'))
  let fixture
  try {
    const personal = await client.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER', limit: 20 })
    const directories = personal.data?.file_list?.files?.filter(item => item.path?.startsWith('/home/')) ?? []
    const directory = directories.find(item => item.file_type === 1 || /Others/i.test(item.name || '')) ?? directories[0]
    if (!directory?.path) throw new Error('Cannot determine a writable personal test directory')
    const remote = `${directory.path.replace(/\/$/, '')}/ugreen-nas-sdk-bench-${randomUUID()}`
    await client.file.mkdir(remote)
    fixture = remote
    const source = join(scratch, 'source.bin')
    function* blocks() {
      for (let remaining = bytes; remaining > 0; remaining -= mib) yield randomBytes(Math.min(remaining, mib))
    }
    await pipeline(blocks(), createWriteStream(source))
    const expected = await fileHash(source)
    const result = { surface: 'sdk-direct-versus-official-unc', note: 'SDK peak includes the Node.js runtime. addedRssMiB is peak minus RSS after the client connects.' }
    for (const backend of ['sdk', 'unc']) {
      const target = `${fixture}/${backend}.bin`
      const download = join(scratch, `${backend}.bin`)
      try {
        const upload = await transfer(backend, 'upload', endpoint, source, target, bytes)
        const read = await transfer(backend, 'download', endpoint, download, target, bytes)
        const integrity = (await stat(download)).size === bytes && await fileHash(download) === expected
        result[backend] = { upload, download: read, integrity }
      } catch (error) {
        result[backend] = { error: errorCode(error) }
      }
    }
    return result
  } finally {
    try {
      if (fixture) await client.file.remove(fixture, { confirm: true, forever: true })
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  }
}

async function main() {
  if (!token || !configuredEndpoint) throw new Error('NAS credentials missing')
  if (args[0] === '--sdk-transfer') {
    const [, direction, local, remote] = args
    const client = clientFor(process.env.UNC_NAS_URL, { timeoutMs: 30_000, maxConcurrent: 1 })
    const chunkBytes = Number(process.env.UGREEN_BENCH_CHUNK_BYTES) || undefined
    try {
      await client.connect()
      const idleRss = process.memoryUsage().rss
      if (direction === 'upload') await client.file.uploadFrom(remote, local, { timeoutMs: 600_000, verify: true, onConflict: 'skip', chunkBytes })
      else if (direction === 'download') await client.file.downloadTo(remote, local, { chunkBytes })
      else throw new Error('Invalid transfer')
      console.log(JSON.stringify({ maxRss: process.resourceUsage().maxRSS, idleRss }))
    } finally { client.close() }
    return
  }
  const count = integer('UGREEN_BENCH_COUNT', 100, 1, 10000)
  const concurrency = integer('UGREEN_BENCH_CONCURRENCY', 4, 1, 16)
  const duration = integer('UGREEN_BENCH_STABILITY_SECONDS', 120, 0, 86400)
  const rounds = integer('UGREEN_BENCH_ROUNDS', 2, 1, 10)
  const opCount = integer('UGREEN_BENCH_OP_COUNT', 4, 1, 1000)
  const timeoutMs = integer('UGREEN_BENCH_TIMEOUT_MS', 10_000, 1000, 120_000)
  const bytes = integer('UGREEN_BENCH_FILE_BYTES', 0, 0, 2 ** 32)
  const sizes = (process.env.UGREEN_BENCH_FILE_SET || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isSafeInteger(value) && value > 0)
  const sweep = (process.env.UGREEN_BENCH_SWEEP || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 16)
  const transferOnly = args[0] === '--transfer-only'
  if (transferOnly && !bytes && sizes.length === 0) throw new Error('Set UGREEN_BENCH_FILE_BYTES for a transfer-only run')
  const output = process.env.UGREEN_BENCH_OUTPUT
  const cliReady = existsSync(cliBin)
  const client = clientFor(configuredEndpoint, { timeoutMs, maxConcurrent: concurrency, retry: 0 })
  const diagnostics = { relayRefreshes: [], dnsMs: [], tlsMs: [], queueMs: [] }
  client.on('relay:refresh', (event) => {
    if (diagnostics.relayRefreshes.length < 20) diagnostics.relayRefreshes.push(event)
  })
  client.on('request:complete', (event) => {
    if (event.dnsMs != null) diagnostics.dnsMs.push(event.dnsMs)
    if (event.tlsMs != null) diagnostics.tlsMs.push(event.tlsMs)
    diagnostics.queueMs.push(event.queueMs)
  })
  try {
    const endpoint = await client.connect()
    const device = identity(await readIdentity(client, timeoutMs))
    const cliDevice = identity(await unc(['ctl', 'os', 'identity'], endpoint, timeoutMs))
    if (!device || !cliDevice || device.model !== cliDevice.model || device.firmware !== cliDevice.firmware) {
      throw new Error('SDK and unc must report the same model and firmware')
    }
    const version = JSON.parse((await run(binary, ['version'], { timeout: 5000 })).stdout).version
    const report = {
      when: new Date().toISOString(),
      commit: gitCommit(),
      device,
      transport: client.status().relay ? 'UGREENlink' : 'direct',
      endpointMode: endpoint === configuredEndpoint ? 'direct' : 'resolved-relay',
      host: { platform: process.platform, arch: process.arch, node: process.version },
      sdk: SDK_VERSION,
      unc: version,
      timeoutMs,
      retry: 0,
      maxConcurrent: concurrency,
      surfaces: {
        sdk: 'in-process client, connection reused, retry disabled for this comparison',
        cli: cliReady ? 'this repository CLI, one process per request, same timeout and retry 0' : 'not built',
        unc: 'official unc, one process per request, same request deadline, no retry',
      },
    }
    async function record(phase, result) {
      report[phase] = result
      if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
      console.error(phase + ' phase finished')
    }
    const surfaces = {
      sdk: (operation) => () => operation(client),
      unc: (command) => () => unc(command, endpoint, timeoutMs),
      cli: (command) => cliReady
        ? () => ownCli(command, endpoint, timeoutMs, concurrency)
        : null,
    }
    async function alternate(requestCount, level, runners, round) {
      const names = Object.keys(runners).filter((name) => runners[name])
      const order = names.map((_, index) => names[(index + round) % names.length])
      const result = { order, endpointMode: 'fixed' }
      for (const name of order) result[name] = await batch(requestCount, level, runners[name])
      return result
    }
    function identityRunners() {
      return {
        sdk: surfaces.sdk((active) => readIdentity(active, timeoutMs)),
        cli: surfaces.cli(['ctl', 'os-identity']),
        unc: surfaces.unc(['ctl', 'os', 'identity']),
      }
    }
    if (!transferOnly) {
      const coldClient = clientFor(configuredEndpoint, { timeoutMs, maxConcurrent: 1, retry: 0 })
      try {
        await coldClient.connect()
        await record('cold', await alternate(1, 1, {
          sdk: () => readIdentity(coldClient, timeoutMs),
          cli: surfaces.cli(['ctl', 'os-identity']),
          unc: surfaces.unc(['ctl', 'os', 'identity']),
        }, 0))
      } finally { coldClient.close() }
      await readIdentity(client, timeoutMs).catch(() => undefined)
      if (cliReady) await ownCli(['ctl', 'os-identity'], endpoint, timeoutMs, 1).catch(() => undefined)
      await unc(['ctl', 'os', 'identity'], endpoint, timeoutMs).catch(() => undefined)
      await record('serial', await alternate(count, 1, identityRunners(), 0))
      const concurrent = []
      for (let round = 0; round < rounds; round++) concurrent.push(await alternate(count, concurrency, identityRunners(), round))
      await record('concurrent', { rounds: concurrent })
      const operations = {
        directory: {
          sdk: surfaces.sdk((active) => active.rpc.call('ugidl.filesystem.Filesystem', 'CategoryOrFileDirList', { root_type: 'ROOT_FOLDER_TYPE_SHARED_FOLDER', page: 1, limit: 5 }, { retry: 0, signal: AbortSignal.timeout(timeoutMs) })),
          cli: surfaces.cli(['file', 'ls', '--root', 'shared']),
          unc: surfaces.unc(['file', 'ls-root']),
        },
        docker: {
          sdk: surfaces.sdk((active) => active.rpc.call('docker.Docker', 'ContainerList', { page_num: 1, page_size: 5 }, { retry: 0, signal: AbortSignal.timeout(timeoutMs) })),
          cli: surfaces.cli(['docker', 'ps']),
          unc: surfaces.unc(['docker', 'ps']),
        },
        storage: {
          sdk: surfaces.sdk((active) => active.rpc.call('storage.Storage', 'VolumeList', {}, { retry: 0, signal: AbortSignal.timeout(timeoutMs) })),
          cli: surfaces.cli(['storage', 'volumes']),
          unc: surfaces.unc(['storage', 'volume', 'ls']),
        },
        monitor: {
          sdk: surfaces.sdk((active) => active.rpc.call('taskserv.TaskManage', 'GetCpuMetric', {}, { retry: 0, signal: AbortSignal.timeout(timeoutMs) })),
          cli: surfaces.cli(['task', 'cpu']),
          unc: surfaces.unc(['taskmgr', 'cpu']),
        },
      }
      const operationReport = {}
      let opRound = 0
      for (const [name, runners] of Object.entries(operations)) {
        operationReport[name] = await alternate(opCount, Math.min(concurrency, opCount), runners, opRound)
        opRound++
      }
      await record('operations', operationReport)
      if (sweep.length) {
        const sweepCount = integer('UGREEN_BENCH_SWEEP_COUNT', 8, 1, 1000)
        const levels = []
        for (const [index, level] of sweep.entries()) {
          const swept = clientFor(endpoint, { timeoutMs, maxConcurrent: level, retry: 0 })
          try {
            levels.push({
              concurrency: level,
              ...(await alternate(sweepCount, level, {
                sdk: () => readIdentity(swept, timeoutMs),
                cli: surfaces.cli(['ctl', 'os-identity']),
                unc: surfaces.unc(['ctl', 'os', 'identity']),
              }, index)),
            })
          } finally { swept.close() }
        }
        await record('sweep', { levels, endpointMode: 'fixed' })
      }
      if (client.status().relay) {
        const full = clientFor(configuredEndpoint, { timeoutMs, maxConcurrent: concurrency, retry: 0 })
        try {
          await record('fullConnect', {
            sdk: { endpointMode: 'lookup', ...(await batch(opCount, Math.min(concurrency, opCount), () => readIdentity(full, timeoutMs))) },
            cli: { endpointMode: 'fixed', ...(cliReady ? await batch(opCount, Math.min(concurrency, opCount), () => ownCli(['ctl', 'os-identity'], endpoint, timeoutMs, concurrency)) : { skipped: 'cli-not-built' }) },
            unc: { endpointMode: 'fixed', ...(await batch(opCount, Math.min(concurrency, opCount), () => unc(['ctl', 'os', 'identity'], endpoint, timeoutMs))) },
          })
        } finally { full.close() }
      }
      if (duration) {
        const order = ['unc', 'sdk', 'cli']
        const stability = { order: order.filter((name) => name !== 'cli' || cliReady) }
        for (const name of stability.order) {
          if (name === 'sdk') stability.sdk = await durationProbe(duration, () => readIdentity(client, timeoutMs))
          if (name === 'unc') stability.unc = await durationProbe(duration, () => unc(['ctl', 'os', 'identity'], endpoint, timeoutMs))
          if (name === 'cli') stability.cli = await durationProbe(duration, () => ownCli(['ctl', 'os-identity'], endpoint, timeoutMs, 1))
        }
        await record('stability', stability)
      }
    }
    const transferSizes = sizes.length ? sizes : bytes ? [bytes] : []
    if (transferSizes.length === 1) await record('fileTransfer', await fileBench(client, endpoint, transferSizes[0]))
    else if (transferSizes.length > 1) {
      const transfers = {}
      for (const size of transferSizes) transfers[String(size)] = await fileBench(client, endpoint, size)
      await record('fileTransfer', transfers)
    }
    const median = (values) => {
      if (!values.length) return null
      const sorted = [...values].sort((left, right) => left - right)
      return sorted[Math.floor(sorted.length / 2)]
    }
    await record('diagnostics', {
      relayRefreshes: diagnostics.relayRefreshes,
      dnsMs: { samples: diagnostics.dnsMs.length, median: median(diagnostics.dnsMs) },
      tlsMs: { samples: diagnostics.tlsMs.length, median: median(diagnostics.tlsMs) },
      queueMs: { samples: diagnostics.queueMs.length, median: median(diagnostics.queueMs) },
    })
    console.log(JSON.stringify(report, null, 2))
    const phases = ['cold', 'serial', 'concurrent', 'operations', 'sweep', 'fullConnect', 'stability']
    const failedBatch = (value) => value && typeof value === 'object' && 'failures' in value
      && (value.unattempted || Object.keys(value.failures).length)
    const walk = (value) => {
      if (!value || typeof value !== 'object') return false
      if (failedBatch(value)) return true
      return Object.values(value).some((child) => walk(child))
    }
    const transferFailed = JSON.stringify(report.fileTransfer ?? {}).includes('"integrity":false')
      || JSON.stringify(report.fileTransfer ?? {}).includes('"error"')
    if (transferFailed || phases.some((phase) => walk(report[phase]))) process.exitCode = 1
  } finally { client.close() }
}

main().catch(error => {
  console.error(`Benchmark failed (${errorCode(error)}): ${error?.constructor === Error && !error.code ? error.message : 'NAS or subprocess operation failed'}`)
  process.exitCode = 1
})
