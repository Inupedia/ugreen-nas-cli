#!/usr/bin/env node
import { execFile } from 'node:child_process'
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

const run = promisify(execFile)
const mib = 1024 ** 2
const args = process.argv.slice(2)
const token = process.env.UGREEN_NAS_TOKEN
const configuredEndpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
const binary = process.env.UGREEN_UNC_PATH || 'unc'
const uncNetworkOptions = ['--format=json', '--timeout=10']
const script = fileURLToPath(import.meta.url)

function readIdentity(client) {
  return client.rpc.call('ctlserv.Internal', 'GetOsIdentity', {}, { signal: AbortSignal.timeout(12_000) })
}

function integer(name, fallback, min, max) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer in [${min}, ${max}]`)
  }
  return value
}

function clientFor(endpoint, timeoutMs = 10_000) {
  return new UgreenNasClient({ endpoint, token, tls: { mode: 'strict' }, timeoutMs })
}

function errorCode(error) {
  const code = String(error?.code ?? error?.name ?? 'unknown')
  return /^[a-z0-9_-]{1,60}$/i.test(code) ? code : 'unknown'
}

function uncProcess(command, endpoint, options = {}) {
  return run(binary, [...command, ...uncNetworkOptions], {
    timeout: 15_000,
    maxBuffer: 4 * mib,
    env: { ...process.env, UNC_NAS_URL: endpoint, UNC_NAS_TOKEN: token },
    ...options,
  })
}

function uncPayload(result) {
  const payload = JSON.parse(result.stdout)
  if (payload.success !== true) throw new Error('unc command was unsuccessful')
  return payload
}

async function unc(command, endpoint) {
  return uncPayload(await uncProcess(command, endpoint))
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
  return {
    requests: count, unattempted: count - sequence, concurrency, successes: times.length, failures,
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

async function transfer(backend, direction, endpoint, local, remote, bytes) {
  const started = performance.now()
  const command = direction === 'upload'
    ? ['file', 'upload', local, remote, '--verify', '--on-conflict=skip', '--stream-timeout=600']
    : ['file', 'download', remote, local, '--stream-timeout=600']
  const common = { timeout: 620_000, env: { ...process.env, UNC_NAS_URL: endpoint, UNC_NAS_TOKEN: token } }
  const child = backend === 'sdk'
    ? run(process.execPath, [script, '--sdk-transfer', direction, local, remote], common)
    : uncProcess(command, endpoint, common)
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
    const sdkPeak = backend === 'sdk' ? Number(result.stdout.trim()) * 1024 : 0
    return {
      bytes,
      seconds: +seconds.toFixed(3),
      mibPerSecond: +(bytes / mib / seconds).toFixed(2),
      peakRssMiB: (sdkPeak || peakRss) ? +((sdkPeak || peakRss) / mib).toFixed(2) : null,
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
    const result = {}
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
    const client = clientFor(process.env.UNC_NAS_URL, 30_000)
    try {
      if (direction === 'upload') await client.file.uploadFrom(remote, local, { timeoutMs: 600_000, verify: true, onConflict: 'skip' })
      else if (direction === 'download') await client.file.downloadTo(remote, local)
      else throw new Error('Invalid transfer')
      console.log(process.resourceUsage().maxRSS)
    } finally { client.close() }
    return
  }
  const count = integer('UGREEN_BENCH_COUNT', 100, 1, 10000)
  const concurrency = integer('UGREEN_BENCH_CONCURRENCY', 4, 1, 16)
  const duration = integer('UGREEN_BENCH_STABILITY_SECONDS', 120, 0, 86400)
  const bytes = integer('UGREEN_BENCH_FILE_BYTES', 0, 0, 2 ** 32)
  const transferOnly = args[0] === '--transfer-only'
  if (transferOnly && !bytes) throw new Error('Set UGREEN_BENCH_FILE_BYTES for a transfer-only run')
  const output = process.env.UGREEN_BENCH_OUTPUT
  const client = clientFor(configuredEndpoint)
  try {
    const endpoint = await client.connect()
    const device = identity(await readIdentity(client))
    const cliDevice = identity(await unc(['ctl', 'os', 'identity'], endpoint))
    if (!device || !cliDevice || device.model !== cliDevice.model || device.firmware !== cliDevice.firmware) {
      throw new Error('SDK and unc must report the same model and firmware')
    }
    const version = JSON.parse((await run(binary, ['version'], { timeout: 5000 })).stdout).version
    const sdkRead = () => readIdentity(client)
    const uncRead = () => unc(['ctl', 'os', 'identity'], endpoint)
    const report = { when: new Date().toISOString(), device, transport: client.status().relay ? 'UGREENlink' : 'direct',
      host: { platform: process.platform, arch: process.arch, node: process.version }, sdk: SDK_VERSION, unc: version }
    async function record(phase, result) {
      report[phase] = result
      if (output) await writeFile(output, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
      console.error(phase + ' phase finished')
    }
    if (!transferOnly) {
      await record('single', { sdk: await batch(1, 1, sdkRead), unc: await batch(1, 1, uncRead) })
      await record('serial', { sdk: await batch(count, 1, sdkRead), unc: await batch(count, 1, uncRead) })
      await record('concurrent', { unc: await batch(count, concurrency, uncRead), sdk: await batch(count, concurrency, sdkRead) })
      if (duration) await record('stability', { sdk: await durationProbe(duration, sdkRead), unc: await durationProbe(duration, uncRead) })
    }
    if (bytes) await record('fileTransfer', await fileBench(client, endpoint, bytes))
    console.log(JSON.stringify(report, null, 2))
    if (Object.values(report.fileTransfer ?? {}).some(row => row.integrity !== true)
        || ['single', 'serial', 'concurrent', 'stability'].some(phase =>
          Object.values(report[phase] ?? {}).some(row => row.unattempted || Object.keys(row.failures).length))) process.exitCode = 1
  } finally { client.close() }
}

main().catch(error => {
  console.error(`Benchmark failed (${errorCode(error)}): ${error?.constructor === Error && !error.code ? error.message : 'NAS or subprocess operation failed'}`)
  process.exitCode = 1
})
