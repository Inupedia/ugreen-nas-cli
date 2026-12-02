/**
 * UGREEN NAS OpenCLI HTTP / WebSocket client.
 *
 * Adapted from BuvkB/dsh-ugreen-nas (MIT). See packages/sdk/NOTICE-dsh-ugreen-nas.txt.
 */

import { randomBytes } from 'node:crypto'
import { lookup as dnsLookupCb } from 'node:dns'
import type { LookupOptions } from 'node:dns'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import type { Agent as HttpAgent } from 'node:http'
import type { Agent as HttpsAgent } from 'node:https'
import { lookup as dnsLookup } from 'node:dns/promises'
import WebSocket from 'ws'
import type { ProtoCatalog } from '../catalog/types.js'
import { OpenCLIError } from '../errors.js'
import { createAgents, type TlsMode, type TlsOptions } from '../tls/agent.js'
import { redactSecrets } from '../util/redact.js'
import { SDK_USER_AGENT } from '../version.js'
import type { RelayRefreshEvent, RequestCompleteEvent, RequestRetryEvent, RequestStartEvent, TransportErrorEvent } from './diagnostics.js'
import { decodeMessage, encodeMessage, methodSchema, type DecodeBytes } from './protobuf.js'
import { detectUgreenlinkId, normalizeEndpoint, resolveEndpoint } from './endpoint.js'
import { DEFAULT_MAX_RESPONSE_BYTES, readHttpResponse } from './http-body.js'
import { adaptConcurrency, isRetryableTransportCode, retryBackoffMs, retryBudget } from './retry.js'
const STREAM_FRAME = { DATA: 0x01, HALF_CLOSE: 0x02, CANCEL: 0x03, STATUS: 0x13 } as const

type Waiter = {
  settled: boolean
  wake: () => void
  onAbort: () => void
}

type StreamItem = { frame?: Record<string, unknown>; error?: Error; done?: boolean }
const MAX_REDIRECTS = 5
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])

/** Block HTTPS downgrade before any credential is forwarded. */
export function assertRedirectPolicy(current: URL, next: URL): void {
  if (next.protocol !== 'http:' && next.protocol !== 'https:') {
    throw new OpenCLIError(`Unsupported redirect protocol: ${next.protocol}`, { code: 'bad_redirect' })
  }
  if (current.protocol === 'https:' && next.protocol === 'http:') {
    throw new OpenCLIError('Refusing to follow an HTTPS to HTTP redirect', { code: 'tls_downgrade' })
  }
}

/** Drop credentials on a host change, and never attach them to plaintext unless opted in. */
export function headersForRedirect(
  current: URL,
  next: URL,
  headers: Record<string, string>,
  allowInsecureHttp: boolean,
): Record<string, string> {
  const nextHeaders = { ...headers }
  if (next.host.toLowerCase() !== current.host.toLowerCase()) delete nextHeaders.Authorization
  if (next.protocol === 'http:' && nextHeaders.Authorization && !allowInsecureHttp) delete nextHeaders.Authorization
  return nextHeaders
}

function decodeStreamStatus(payload: Buffer): { code?: number; message?: string } {
  const catalog: ProtoCatalog = {
    messages: {
      'opencli.StreamStatus': {
        fields: [
          { name: 'code', number: 1, type: 'INT32' },
          { name: 'message', number: 2, type: 'STRING' },
        ],
      },
    },
    enums: {},
  }
  try {
    return decodeMessage(catalog, 'opencli.StreamStatus', payload) as { code?: number; message?: string }
  } catch {
    return {}
  }
}

export const unwrapOpenCLIResult = <T>(result: T | { value: T }): T =>
  result && typeof result === 'object' && Object.prototype.hasOwnProperty.call(result, 'value')
    ? (result as { value: T }).value
    : (result as T)

export type OpenCLIClientOptions = {
  endpoint: string
  token: string
  timeoutMs?: number
  /** @deprecated Prefer tls.mode. Kept for explicit local testing only. */
  rejectUnauthorized?: boolean
  tls?: TlsOptions
  fetchImpl?: typeof fetch
  lookupImpl?: typeof dnsLookup
  userAgent?: string
  /**
   * Allow Authorization over http://. Default false.
   * Plaintext is refused so a token is not sent before a protected channel exists.
   */
  allowInsecureHttp?: boolean
  /** In-flight request cap for this NAS. Default 4. */
  maxConcurrent?: number
  /**
   * Lower the in-flight cap after consecutive transport errors on a UGREENlink relay.
   * Default true. Direct connections keep the configured cap.
   */
  adaptiveConcurrency?: boolean
  /** Largest accepted HTTP response body. Default 32 MiB. */
  maxResponseBytes?: number
}

/** A stale UGREENlink relay is refreshed after a transport failure. Only idempotent calls are retried. */
export function relayRefreshPlan(relay: boolean, idempotent: boolean | undefined, code: string): 'retry' | 'drop' | 'none' {
  if (!relay || (code !== 'timeout' && code !== 'network')) return 'none'
  return idempotent === true ? 'retry' : 'drop'
}

export type CallOptions = {
  socketId: string
  service: string
  method: string
  request?: Record<string, unknown>
  catalog: ProtoCatalog
  signal?: AbortSignal
  /** Required before any retry. Deletes, moves, and uploads must leave this unset. */
  idempotent?: boolean
  retry?: number
  /** `buffer` returns protobuf bytes as Buffer. The default `base64` string is the public RPC shape. */
  bytes?: DecodeBytes
}

export type CallResult = {
  value: Record<string, unknown>
  raw: Buffer
  headers: http.IncomingHttpHeaders
}

type HttpResponse = {
  statusCode: number
  headers: http.IncomingHttpHeaders
  body: Buffer
}

type RequestTimings = { dnsMs?: number; tlsMs?: number; address?: string; bytesOut?: number }

function roundMs(value: number): number {
  return Math.round(value * 100) / 100
}

export function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host
  } catch {
    return endpoint
  }
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  if (signal?.aborted) return Promise.reject(new OpenCLIError('The request was aborted', { code: 'aborted' }))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new OpenCLIError('The request was aborted', { code: 'aborted' }))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class OpenCLIClient extends EventEmitter {
  rawEndpoint: string
  endpoint: string
  token: string
  timeoutMs: number
  rejectUnauthorized: boolean
  tlsMode: TlsMode
  httpAgent: HttpAgent
  httpsAgent: HttpsAgent
  fetchImpl?: typeof fetch
  lookupImpl?: typeof dnsLookup
  userAgent: string
  allowInsecureHttp: boolean
  maxConcurrent: number
  adaptiveConcurrency: boolean
  maxResponseBytes: number
  readonly relay: boolean
  closed = false
  private inflight = 0
  private concurrencyLimit: number
  private consecutiveErrors = 0
  private consecutiveSuccesses = 0
  private cooldownUntil = 0
  private readonly waiters: Waiter[] = []
  private readonly liveSignals = new Set<AbortController>()
  private readonly sockets = new Set<WebSocket>()
  private resolvePromise: Promise<string> | null = null
  private relayGeneration = 0
  private resolved = false

  constructor(options: OpenCLIClientOptions) {
    super()
    this.rawEndpoint = normalizeEndpoint(options.endpoint)
    this.endpoint = this.rawEndpoint
    this.token = String(options.token || '').trim()
    this.timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 15_000
    this.userAgent = options.userAgent || SDK_USER_AGENT
    this.allowInsecureHttp = options.allowInsecureHttp === true
    this.maxConcurrent = Math.max(1, Number(options.maxConcurrent) || 4)
    this.adaptiveConcurrency = options.adaptiveConcurrency !== false
    this.concurrencyLimit = this.maxConcurrent
    this.maxResponseBytes = Number(options.maxResponseBytes) > 0 ? Number(options.maxResponseBytes) : DEFAULT_MAX_RESPONSE_BYTES
    this.relay = detectUgreenlinkId(this.rawEndpoint) !== null
    this.fetchImpl = options.fetchImpl
    this.lookupImpl = options.lookupImpl

    let tlsOpts: TlsOptions = options.tls ?? { mode: 'strict' }
    // Legacy escape hatch: only when explicitly set false AND no tls.mode provided.
    if (options.rejectUnauthorized === false && !options.tls) {
      tlsOpts = { mode: 'insecure' }
    }
    const agents = createAgents(tlsOpts)
    this.httpAgent = agents.httpAgent
    this.httpsAgent = agents.httpsAgent
    this.rejectUnauthorized = agents.rejectUnauthorized
    this.tlsMode = agents.mode
  }

  get configured(): boolean {
    return Boolean(this.endpoint && this.token)
  }

  async ensureEndpoint(): Promise<string> {
    if (!this.rawEndpoint || this.resolved) return this.endpoint
    if (!this.resolvePromise) {
      const generation = this.relayGeneration
      this.resolvePromise = resolveEndpoint(this.rawEndpoint, {
        timeoutMs: Math.min(this.timeoutMs, 8000),
        fetchImpl: this.fetchImpl,
        lookupImpl: this.lookupImpl,
        userAgent: this.userAgent,
      })
        .then((resolved) => {
          const nextHost = endpointHost(resolved)
          if (generation === this.relayGeneration) {
            const previousHost = endpointHost(this.endpoint)
            this.endpoint = resolved
            this.resolved = true
            if (generation > 0 && previousHost !== nextHost) {
              const event: RelayRefreshEvent = { previousHost, nextHost, reason: 'resolved' }
              this.emit('relay:refresh', event)
            }
          }
          return resolved
        })
        .catch((error) => {
          if (generation === this.relayGeneration) this.resolvePromise = null
          throw error
        })
    }
    return this.resolvePromise
  }

  /** Drop a cached UGREENlink relay so the next call looks it up again. Direct URLs are unchanged. */
  refreshRelay(): void {
    if (!this.relay) return
    const event: RelayRefreshEvent = { previousHost: endpointHost(this.endpoint), reason: 'transport' }
    this.relayGeneration++
    this.resolved = false
    this.resolvePromise = null
    this.emit('relay:refresh', event)
  }

  status() {
    return {
      closed: this.closed,
      endpoint: this.endpoint,
      relay: this.relay,
      endpointResolved: this.resolved,
      tlsMode: this.tlsMode,
      inflight: this.inflight,
      queued: this.waiters.length,
      maxConcurrent: this.maxConcurrent,
      effectiveConcurrency: this.currentLimit(),
    }
  }

  private currentLimit(): number {
    return this.relay && this.adaptiveConcurrency ? this.concurrencyLimit : this.maxConcurrent
  }

  private noteOutcome(outcome: 'success' | 'transport'): void {
    if (!this.relay || !this.adaptiveConcurrency) return
    const next = adaptConcurrency({
      limit: this.concurrencyLimit,
      configured: this.maxConcurrent,
      consecutiveErrors: this.consecutiveErrors,
      consecutiveSuccesses: this.consecutiveSuccesses,
    }, outcome)
    this.concurrencyLimit = next.limit
    this.consecutiveErrors = next.consecutiveErrors
    this.consecutiveSuccesses = next.consecutiveSuccesses
    if (next.changed && outcome === 'transport') this.cooldownUntil = Date.now() + retryBackoffMs(0)
    if (next.limit > this.inflight) this.pump()
  }

  private waitCooldown(signal?: AbortSignal): Promise<void> {
    return abortableDelay(this.cooldownUntil - Date.now(), signal)
  }

  close(): void {
    this.closed = true
    for (const controller of this.liveSignals) controller.abort()
    for (const socket of this.sockets) {
      try {
        socket.terminate()
      } catch {
        /* already closed */
      }
    }
    this.sockets.clear()
    const pending = this.waiters.splice(0)
    for (const waiter of pending) waiter.wake()
    this.httpAgent.destroy()
    this.httpsAgent.destroy()
  }

  private acquire(signal?: AbortSignal): Promise<{ queueMs: number }> {
    const started = performance.now()
    if (this.closed) return Promise.reject(new OpenCLIError('Client is closed', { code: 'closed' }))
    if (signal?.aborted) {
      return Promise.reject(new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted' }))
    }
    if (this.cooldownUntil > Date.now()) {
      return this.waitCooldown(signal).then(() => this.acquire(signal))
    }
    return this.takeSlot(signal, started)
  }

  private takeSlot(signal: AbortSignal | undefined, started: number): Promise<{ queueMs: number }> {
    if (this.closed) return Promise.reject(new OpenCLIError('Client is closed', { code: 'closed' }))
    if (signal?.aborted) {
      return Promise.reject(new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted' }))
    }
    if (this.inflight < this.currentLimit()) {
      this.inflight += 1
      return Promise.resolve({ queueMs: performance.now() - started })
    }
    return new Promise((resolve, reject) => {
      const entry: Waiter = {
        settled: false,
        wake: () => {
          if (entry.settled) return
          entry.settled = true
          signal?.removeEventListener('abort', entry.onAbort)
          if (this.closed || signal?.aborted) {
            reject(new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted' }))
            return
          }
          this.inflight += 1
          resolve({ queueMs: performance.now() - started })
        },
        onAbort: () => {
          if (entry.settled) return
          entry.settled = true
          const index = this.waiters.indexOf(entry)
          if (index >= 0) this.waiters.splice(index, 1)
          signal?.removeEventListener('abort', entry.onAbort)
          reject(new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted' }))
        },
      }
      this.waiters.push(entry)
      signal?.addEventListener('abort', entry.onAbort)
    })
  }

  private release(): void {
    this.inflight = Math.max(0, this.inflight - 1)
    this.pump()
  }

  private pump(): void {
    while (this.waiters.length > 0 && this.inflight < this.currentLimit()) {
      const next = this.waiters.shift()
      const before = this.inflight
      next?.wake()
      if (this.inflight === before) continue
    }
  }

  /**
   * Run one NAS operation under the client concurrency limit.
   * The linked signal aborts when the caller aborts or when `close()` runs.
   */
  async schedule<T>(signal: AbortSignal | undefined, run: (signal: AbortSignal, meta: { queueMs: number }) => Promise<T>): Promise<T> {
    if (this.closed) throw new OpenCLIError('Client is closed', { code: 'closed' })
    const linked = new AbortController()
    const onAbort = () => linked.abort()
    if (signal?.aborted) linked.abort()
    else signal?.addEventListener('abort', onAbort)
    this.liveSignals.add(linked)
    let acquired = false
    let generation: number | undefined
    try {
      const slot = await this.acquire(linked.signal)
      acquired = true
      if (linked.signal.aborted) {
        throw new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted' })
      }
      generation = this.relayGeneration
      const value = await run(linked.signal, slot)
      this.noteOutcome('success')
      return value
    } catch (error) {
      const code = error instanceof OpenCLIError ? error.code : ''
      if (isRetryableTransportCode(code)) this.noteOutcome('transport')
      if (generation === this.relayGeneration && relayRefreshPlan(this.relay, false, code) !== 'none') this.refreshRelay()
      throw error
    } finally {
      signal?.removeEventListener('abort', onAbort)
      this.liveSignals.delete(linked)
      if (acquired) this.release()
    }
  }

  /** Refuse to attach a bearer token to plaintext HTTP unless explicitly allowed. */
  assertProtectedTransport(url: URL): void {
    if (url.protocol === 'http:' && !this.allowInsecureHttp) {
      throw new OpenCLIError(
        'Refusing to send the access token over plaintext HTTP. Use HTTPS, or set allowInsecureHttp for a trusted lab only.',
        { code: 'insecure_transport' },
      )
    }
  }

  async call(options: CallOptions): Promise<CallResult> {
    if (this.closed) throw new OpenCLIError('Client is closed', { code: 'closed' })
    if (options.signal?.aborted) throw new OpenCLIError('The request was aborted', { code: 'aborted' })
    const attempts = retryBudget(options.idempotent, options.retry, this.relay)
    const id = randomBytes(4).toString('hex')
    let last: unknown
    let queueMs = 0
    for (let attempt = 0; attempt < attempts; attempt++) {
      const started = performance.now()
      const timings: RequestTimings = {}
      try {
        const result = await this.schedule(options.signal, (signal, meta) => {
          queueMs = meta.queueMs
          const start: RequestStartEvent = {
            id,
            service: options.service,
            method: options.method,
            socketId: options.socketId,
            attempt,
            queueMs: roundMs(queueMs),
          }
          this.emit('request:start', start)
          return this.callOnce({ ...options, signal }, timings)
        })
        this.emit('request:complete', this.completeEvent(options, id, true, undefined, started, queueMs, attempt + 1, timings, result.raw.length))
        return result
      } catch (error) {
        last = error
        const code = error instanceof OpenCLIError ? error.code : 'unknown'
        const message = redactSecrets(error instanceof Error ? error.message : 'request failed')
        if (isRetryableTransportCode(code)) {
          const failure: TransportErrorEvent = { id, service: options.service, method: options.method, code, message }
          this.emit('transport:error', failure)
        }
        const retryable = options.idempotent === true && isRetryableTransportCode(code) && attempt + 1 < attempts
        if (!retryable) {
          this.emit('request:complete', this.completeEvent(options, id, false, code, started, queueMs, attempt + 1, timings, 0))
          throw error
        }
        const delayMs = retryBackoffMs(attempt)
        const retry: RequestRetryEvent = { id, service: options.service, method: options.method, attempt: attempt + 1, code, delayMs }
        this.emit('request:retry', retry)
        await abortableDelay(delayMs, options.signal)
      }
    }
    throw last
  }

  private completeEvent(
    options: CallOptions,
    id: string,
    ok: boolean,
    code: string | undefined,
    started: number,
    queueMs: number,
    attempts: number,
    timings: RequestTimings,
    bytesIn: number,
  ): RequestCompleteEvent {
    return {
      id,
      service: options.service,
      method: options.method,
      ok,
      ...(code ? { code } : {}),
      durationMs: roundMs(performance.now() - started),
      queueMs: roundMs(queueMs),
      attempts,
      bytesOut: timings.bytesOut ?? 0,
      bytesIn,
      ...(timings.dnsMs === undefined ? {} : { dnsMs: roundMs(timings.dnsMs) }),
      ...(timings.tlsMs === undefined ? {} : { tlsMs: roundMs(timings.tlsMs) }),
      endpointHost: endpointHost(this.endpoint),
      ...(timings.address ? { resolvedAddress: timings.address } : {}),
      effectiveConcurrency: this.currentLimit(),
    }
  }

  private async callOnce(options: CallOptions, timings: RequestTimings = {}): Promise<CallResult> {
    if (!this.configured) throw new OpenCLIError('NAS endpoint or access token is not configured', { code: 'not_configured' })
    const endpoint = await this.ensureEndpoint()
    const url = new URL(endpoint)
    this.assertProtectedTransport(url)
    const { inputType, outputType } = methodSchema(options.catalog, options.service, options.method)
    const body = encodeMessage(options.catalog, inputType, options.request || {})
    timings.bytesOut = body.length
    const fullMethod = `/${options.service}/${options.method}`.replace(/^\/+/, '')
    const target = new URL(
      `${url.pathname.replace(/\/$/, '')}/ugreen/opencli/v1/${encodeURIComponent(options.socketId)}/${fullMethod}`,
      url,
    )
    target.search = ''
    target.hash = ''
    this.assertProtectedTransport(target)
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/x-protobuf',
      Accept: 'application/x-protobuf',
      'X-OpenCLI-Body-Format': 'protobuf',
      'Content-Length': String(body.length),
      'User-Agent': this.userAgent,
    }
    const response = await this.request(target, headers, body, 0, options.signal, timings)
    const grpcCode = response.headers['x-grpc-code']
    if (response.statusCode === 200 && (grpcCode === undefined || grpcCode === '0')) {
      try {
        return {
          value: decodeMessage(options.catalog, outputType, response.body, { bytes: options.bytes ?? 'base64' }),
          raw: response.body,
          headers: response.headers,
        }
      } catch (error) {
        throw new OpenCLIError(`OpenCLI response decode failed: ${(error as Error).message}`, {
          code: 'decode_failed',
          status: response.statusCode,
        })
      }
    }
    type ErrorBody = { message?: string; code?: string; request_id?: string }
    let parsed: ErrorBody = {}
    try {
      parsed = JSON.parse(response.body.toString('utf8')) as ErrorBody
    } catch {
      parsed = {}
    }
    const message = parsed.message || parsed.code || `OpenCLI HTTP ${response.statusCode}`
    throw new OpenCLIError(message, {
      code: parsed.code || (grpcCode ? `grpc_${String(grpcCode)}` : 'http_error'),
      status: response.statusCode,
      requestId: parsed.request_id || (response.headers['x-request-id'] as string | undefined),
    })
  }

  async callStream(
    options: CallOptions & {
      timeoutMs?: number
      /** Additional client-stream DATA payloads after the first `request` (e.g. upload chunks). */
      moreRequests?: Record<string, unknown>[]
    },
  ): Promise<Record<string, unknown>[]> {
    const messages: Record<string, unknown>[] = []
    for await (const message of this.iterateStream(options)) messages.push(message)
    return messages
  }

  /**
   * Yield WebSocket DATA frames as they arrive. A paused consumer pauses the socket,
   * so the NAS is not asked to fill an unbounded local buffer.
   */
  async *iterateStream(
    options: CallOptions & {
      timeoutMs?: number
      moreRequests?: Record<string, unknown>[]
    },
  ): AsyncGenerator<Record<string, unknown>> {
    if (this.closed) throw new OpenCLIError('Client is closed', { code: 'closed' })
    if (options.signal?.aborted) throw new OpenCLIError('The stream was aborted', { code: 'aborted' })
    if (!this.configured) throw new OpenCLIError('NAS endpoint or access token is not configured', { code: 'not_configured' })
    const linked = new AbortController()
    const onCallerAbort = () => linked.abort()
    if (options.signal?.aborted) linked.abort()
    else options.signal?.addEventListener('abort', onCallerAbort)
    this.liveSignals.add(linked)
    let acquired = false
    let socket: WebSocket | undefined
    let received = 0
    let generation: number | undefined
    let completed = false
    let failureCode: string | undefined
    const id = randomBytes(4).toString('hex')
    const started = performance.now()
    let queueMs = 0
    try {
      const slot = await this.acquire(linked.signal)
      queueMs = slot.queueMs
      acquired = true
      const start: RequestStartEvent = {
        id,
        service: options.service,
        method: options.method,
        socketId: options.socketId,
        attempt: 0,
        queueMs: roundMs(slot.queueMs),
      }
      this.emit('request:start', start)
      if (linked.signal.aborted) {
        throw new OpenCLIError(this.closed ? 'Client is closed' : 'The stream was aborted', { code: this.closed ? 'closed' : 'aborted' })
      }
      generation = this.relayGeneration
      const endpoint = await this.ensureEndpoint()
      if (linked.signal.aborted) {
        throw new OpenCLIError(this.closed ? 'Client is closed' : 'The stream was aborted', { code: this.closed ? 'closed' : 'aborted' })
      }
      const url = new URL(endpoint)
      this.assertProtectedTransport(url)
      const { inputType, outputType } = methodSchema(options.catalog, options.service, options.method)
      const frames = [options.request || {}, ...(options.moreRequests || [])].map((req) =>
        encodeMessage(options.catalog, inputType, req),
      )
      const protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const fullMethod = `${options.service}/${options.method}`.replace(/^\/+/, '')
      const wsUrl = `${protocol}//${url.host}${url.pathname.replace(/\/$/, '')}/ugreen/opencli/v1/${encodeURIComponent(options.socketId)}/${fullMethod}`
      const waitMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : this.timeoutMs
      socket = new WebSocket(wsUrl, ['ugreen.opencli.grpc-stream.v1'], {
        headers: { Authorization: `Bearer ${this.token}`, 'User-Agent': this.userAgent },
        rejectUnauthorized: this.rejectUnauthorized,
        agent: url.protocol === 'https:' ? this.httpsAgent : undefined,
        handshakeTimeout: waitMs,
        perMessageDeflate: false,
      })
      this.sockets.add(socket)
      const queue: StreamItem[] = []
      let notify: (() => void) | null = null
      let settled = false
      let gotStatus = false
      const push = (item: StreamItem) => {
        if (settled) return
        if (item.error || item.done) settled = true
        queue.push(item)
        if (queue.length > 0) {
          try {
            socket?.pause()
          } catch {
            /* not open yet */
          }
        }
        notify?.()
        notify = null
      }
      const timer = setTimeout(() => {
        push({ error: new OpenCLIError(`OpenCLI stream timed out (${waitMs}ms)`, { code: 'timeout' }) })
        try {
          socket?.terminate()
        } catch {
          /* already closed */
        }
      }, waitMs)
      linked.signal.addEventListener(
        'abort',
        () => {
          push({
            error: new OpenCLIError(this.closed ? 'Client is closed' : 'The stream was aborted', {
              code: this.closed ? 'closed' : 'aborted',
            }),
          })
          try {
            socket?.terminate()
          } catch {
            /* already closed */
          }
        },
        { once: true },
      )
      socket.on('open', () => {
        try {
          for (const body of frames) socket!.send(Buffer.concat([Buffer.from([STREAM_FRAME.DATA]), body]))
          socket!.send(Buffer.from([STREAM_FRAME.HALF_CLOSE]))
        } catch (error) {
          push({ error: new OpenCLIError(`OpenCLI stream send failed: ${(error as Error).message}`, { code: 'network' }) })
        }
      })
      socket.on('message', (data) => {
        const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)
        if (buffer.length < 1) return
        const type = buffer[0]!
        const payload = buffer.subarray(1)
        if (type === STREAM_FRAME.DATA) {
          try {
            received += 1
            push({ frame: decodeMessage(options.catalog, outputType, payload) })
          } catch (error) {
            push({ error: new OpenCLIError(`OpenCLI stream decode failed: ${(error as Error).message}`, { code: 'decode_failed' }) })
          }
        } else if (type === STREAM_FRAME.STATUS) {
          gotStatus = true
          clearTimeout(timer)
          if (payload.length === 0) {
            push({ done: true })
            return
          }
          const status = decodeStreamStatus(payload)
          push({ error: new OpenCLIError(status.message || 'OpenCLI stream failed', { code: 'stream_error' }) })
        }
      })
      socket.on('error', (error) => {
        clearTimeout(timer)
        push({ error: new OpenCLIError(`Cannot connect to NAS stream: ${error.message}`, { code: 'network', cause: error }) })
      })
      socket.on('close', (code, reason) => {
        clearTimeout(timer)
        if (gotStatus || settled) {
          push({ done: true })
          return
        }
        push({
          error: new OpenCLIError(
            `OpenCLI stream closed without STATUS (code ${code}${reason?.length ? ': ' + reason.toString() : ''}, received ${received} frames)`,
            { code: 'stream_closed' },
          ),
        })
      })
      for (;;) {
        while (queue.length === 0) {
          await new Promise<void>((resolve) => {
            notify = resolve
          })
        }
        const item = queue.shift()!
        if (queue.length === 0 && socket.readyState === WebSocket.OPEN) {
          try {
            socket.resume()
          } catch {
            /* closing */
          }
        }
        if (item.error) throw item.error
        if (item.done) {
          completed = true
          return
        }
        if (item.frame) yield item.frame
      }
    } catch (error) {
      const code = error instanceof OpenCLIError ? error.code : 'unknown'
      failureCode = code || 'unknown'
      if (isRetryableTransportCode(code)) {
        this.noteOutcome('transport')
        const failure: TransportErrorEvent = {
          id,
          service: options.service,
          method: options.method,
          code,
          message: redactSecrets(error instanceof Error ? error.message : 'stream failed'),
        }
        this.emit('transport:error', failure)
      }
      if (generation === this.relayGeneration && relayRefreshPlan(this.relay, false, code) !== 'none') this.refreshRelay()
      throw error
    } finally {
      if (completed) this.noteOutcome('success')
      if (acquired) {
        this.emit('request:complete', this.completeEvent(options, id, completed, completed ? undefined : failureCode, started, queueMs, 1, {}, 0))
      }
      options.signal?.removeEventListener('abort', onCallerAbort)
      this.liveSignals.delete(linked)
      if (socket) {
        this.sockets.delete(socket)
        try {
          socket.terminate()
        } catch {
          /* already closed */
        }
      }
      if (acquired) this.release()
    }
  }

  request(
    target: URL | string,
    headers: Record<string, string>,
    body: Buffer | undefined,
    redirects = 0,
    signal?: AbortSignal,
    timings?: RequestTimings,
  ): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
      const url = target instanceof URL ? target : new URL(target)
      const lib = url.protocol === 'http:' ? http : https
      const req = lib.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || (url.protocol === 'http:' ? 80 : 443),
          path: `${url.pathname}${url.search}`,
          method: body === undefined ? 'GET' : 'POST',
          headers,
          agent: url.protocol === 'http:' ? this.httpAgent : this.httpsAgent,
          rejectUnauthorized: this.rejectUnauthorized,
          signal,
          lookup: timings
            ? (hostname: string, options: LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | import('node:dns').LookupAddress[], family: number) => void) => {
                const started = performance.now()
                dnsLookupCb(hostname, options, (err, address, family) => {
                  timings.dnsMs = (timings.dnsMs ?? 0) + (performance.now() - started)
                  if (!err && typeof address === 'string' && address) timings.address = address
                  else if (!err && Array.isArray(address)) {
                    const first = address.find((item) => item && typeof item.address === 'string')
                    if (first) timings.address = first.address
                  }
                  callback(err, address, typeof family === 'number' ? family : 4)
                })
              }
            : undefined,
        },
        (res) => {
          const statusCode = res.statusCode || 0
          const location = res.headers?.location
          if (REDIRECT_STATUS.has(statusCode) && location) {
            res.resume()
            if (redirects >= MAX_REDIRECTS) {
              reject(new OpenCLIError(`Too many redirects (>${MAX_REDIRECTS})`, { code: 'too_many_redirects', status: statusCode }))
              return
            }
            let next: URL
            try {
              next = new URL(location, url)
            } catch {
              reject(new OpenCLIError(`Invalid redirect: ${location}`, { code: 'bad_redirect' }))
              return
            }
            try {
              assertRedirectPolicy(url, next)
            } catch (error) {
              reject(error)
              return
            }
            const nextHeaders = headersForRedirect(url, next, headers, this.allowInsecureHttp)
            const nextBody = statusCode === 303 ? undefined : body
            if (statusCode === 303) nextHeaders['Content-Length'] = '0'
            resolve(this.request(next, nextHeaders, nextBody, redirects + 1, signal, timings))
            return
          }
          readHttpResponse(res, this.maxResponseBytes).then(
            (body) => resolve({ statusCode, headers: res.headers, body }),
            reject,
          )
        },
      )
      if (timings && url.protocol === 'https:') {
        req.on('socket', (socket) => {
          if (!socket.connecting) return
          const started = performance.now()
          socket.once('secureConnect', () => {
            timings.tlsMs = (timings.tlsMs ?? 0) + (performance.now() - started)
          })
        })
      }
      req.setTimeout(this.timeoutMs, () => {
        req.destroy(new OpenCLIError(`OpenCLI request timed out (${this.timeoutMs}ms)`, { code: 'timeout' }))
      })
      req.on('error', (error) => {
        if (error instanceof OpenCLIError) reject(error)
        else if ((error as { name?: string }).name === 'AbortError') {
          reject(new OpenCLIError(this.closed ? 'Client is closed' : 'The request was aborted', { code: this.closed ? 'closed' : 'aborted', cause: error }))
        }
        else reject(new OpenCLIError(`Cannot connect to NAS: ${error.message}`, { code: 'network', cause: error }))
      })
      req.end(body)
    })
  }
}

export { detectUgreenlinkId, normalizeEndpoint, resolveEndpoint }
