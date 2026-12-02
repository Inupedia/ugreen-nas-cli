import { loadCatalog } from './catalog/index.js'
import type { ProtoCatalog } from './catalog/types.js'
import type { DiagnosticEvent, DiagnosticListenerMap } from './protocol/diagnostics.js'
import { OpenCLIClient, type OpenCLIClientOptions, unwrapOpenCLIResult } from './protocol/opencli.js'
import type { DecodeBytes } from './protocol/protobuf.js'
import { SOCKET } from './sockets.js'
import { AppApi } from './api/app.js'
import { CtlApi } from './api/ctl.js'
import { DockerApi } from './api/docker.js'
import { DownloadApi } from './api/download.js'
import { FileApi } from './api/file.js'
import { SearchApi } from './api/search.js'
import { StorageApi } from './api/storage.js'
import { TaskApi } from './api/task.js'
import { OpenCLIError } from './errors.js'
import type { RpcInput, RpcMethodName, RpcOutput, RpcResult, RpcServiceName } from './generated/catalog-types.js'
import { RPC_METHODS, type RpcMethod } from './generated/methods.js'
import { socketForService } from './rpc.js'
import { inheritSignal } from './protocol/call-context.js'
import { isReplayableRead } from './rpc-semantics.js'
import { classifyProbe, type CapabilityState } from './capabilities.js'

export type UgreenNasClientOptions = OpenCLIClientOptions & {
  catalog?: ProtoCatalog
  /** Default retry count for idempotent reads. `0` disables retries, including the extra relay attempt. */
  retry?: number
}

export type RpcCallOptions = {
  socketId?: string
  signal?: AbortSignal
  timeoutMs?: number
  idempotent?: boolean
  retry?: number
  bytes?: DecodeBytes
}

type RpcCaller = {
  <S extends RpcServiceName, M extends RpcMethodName<S>>(
    service: S,
    method: M,
    request?: RpcInput<S, M>,
    options?: RpcCallOptions,
  ): Promise<RpcResult<S, M>>
}

type RpcRawCaller = (
  service: string,
  method: string,
  request?: Record<string, unknown>,
  options?: RpcCallOptions,
) => Promise<Record<string, unknown> | Array<Record<string, unknown>>>

type TypedRpcOutput<S extends string, M extends string> = S extends RpcServiceName
  ? M extends RpcMethodName<S>
    ? RpcOutput<S, M>
    : Record<string, unknown>
  : Record<string, unknown>

/**
 * High-level typed facade over OpenCLI.
 * Domain modules share one transport client (connection reuse).
 */
export class UgreenNasClient {
  readonly transport: OpenCLIClient
  readonly catalog: ProtoCatalog
  private readonly defaultRetry?: number
  readonly file: FileApi
  readonly storage: StorageApi
  readonly task: TaskApi
  readonly app: AppApi
  readonly docker: DockerApi
  readonly download: DownloadApi
  readonly ctl: CtlApi
  readonly search: SearchApi

  get endpoint(): string {
    return this.transport.endpoint
  }

  get tlsMode() {
    return this.transport.tlsMode
  }

  async connect(): Promise<string> {
    return this.transport.ensureEndpoint()
  }

  close(): void {
    this.transport.close()
  }

  /** Diagnostic events are silent unless a listener is attached. They omit tokens and request bodies. */
  on<K extends DiagnosticEvent>(event: K, listener: DiagnosticListenerMap[K]): this {
    this.transport.on(event, listener as (...args: unknown[]) => void)
    return this
  }

  off<K extends DiagnosticEvent>(event: K, listener: DiagnosticListenerMap[K]): this {
    this.transport.off(event, listener as (...args: unknown[]) => void)
    return this
  }

  status() {
    return this.transport.status()
  }

  /**
   * Low-level call. A catalog entry is not exposed as a CLI or MCP tool.
   * Known service and method names infer the catalog request and response types.
   * Streaming methods return the collected frames; use `iterateStream` to consume each frame.
   */
  readonly rpc: { call: RpcCaller; callRaw: RpcRawCaller }

  constructor(options: UgreenNasClientOptions) {
    this.catalog = options.catalog ?? loadCatalog()
    this.defaultRetry = options.retry
    this.transport = new OpenCLIClient(options)
    this.file = new FileApi(this)
    this.storage = new StorageApi(this)
    this.task = new TaskApi(this)
    this.app = new AppApi(this)
    this.docker = new DockerApi(this)
    this.download = new DownloadApi(this)
    this.ctl = new CtlApi(this)
    this.search = new SearchApi(this)
    const invoke = (service: string, method: string, request?: Record<string, unknown>, options?: RpcCallOptions) =>
      this.rpcCall(service, method, request ?? {}, options ?? {})
    this.rpc = {
      call: invoke as RpcCaller,
      callRaw: invoke,
    }
  }

  private rpcCall(service: string, method: string, request: Record<string, unknown>, options: RpcCallOptions) {
    const spec: RpcMethod | undefined = RPC_METHODS[`${service}/${method}`]
    if (!spec) throw new OpenCLIError(`Unknown RPC ${service}/${method}`, { code: 'unknown_rpc' })
    const socketId = options.socketId || socketForService(service)
    if (!socketId) {
      throw new OpenCLIError(`No socket mapping for ${service}. Pass socketId.`, { code: 'unknown_socket' })
    }
    if (spec.serverStreaming || spec.clientStreaming) {
      return this.callStream(socketId, service, method, request, options.timeoutMs, undefined, inheritSignal(options.signal))
    }
    return this.call(socketId, service, method, request, options)
  }

  async call<S extends string, M extends string>(
    socketId: string,
    service: S,
    method: M,
    request: Record<string, unknown> = {},
    options: { signal?: AbortSignal; idempotent?: boolean; retry?: number; bytes?: DecodeBytes } = {},
  ): Promise<TypedRpcOutput<S, M>> {
    const result = await this.transport.call({
      socketId,
      service,
      method,
      request,
      catalog: this.catalog,
      signal: inheritSignal(options.signal),
      idempotent: options.idempotent ?? isReplayableRead(service, method),
      retry: options.retry ?? this.defaultRetry,
      bytes: options.bytes,
    })
    return unwrapOpenCLIResult(result) as TypedRpcOutput<S, M>
  }

  async callStream(
    socketId: string,
    service: string,
    method: string,
    request: Record<string, unknown> = {},
    timeoutMs?: number,
    moreRequests?: Record<string, unknown>[],
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>[]> {
    return this.transport.callStream({
      socketId,
      service,
      method,
      request,
      catalog: this.catalog,
      timeoutMs,
      moreRequests,
      signal: inheritSignal(signal),
    })
  }

  iterateStream(
    socketId: string,
    service: string,
    method: string,
    request: Record<string, unknown> = {},
    options: { timeoutMs?: number; signal?: AbortSignal; moreRequests?: Record<string, unknown>[] } = {},
  ): AsyncGenerator<Record<string, unknown>> {
    return this.transport.iterateStream({
      socketId,
      service,
      method,
      request,
      catalog: this.catalog,
      timeoutMs: options.timeoutMs,
      moreRequests: options.moreRequests,
      signal: inheritSignal(options.signal),
    })
  }

  /**
   * Read-only capability snapshot. Write and delete stay `unknown`; they are not probed.
   */
  async capabilities(): Promise<{
    model: string
    firmware: string
    capabilities: Record<string, Record<string, CapabilityState>>
  }> {
    const capabilities: Record<string, Record<string, CapabilityState>> = {
      ctl: { osIdentity: 'unknown' },
      storage: { volumes: 'unknown' },
      task: { overview: 'unknown' },
      docker: { list: 'unknown', create: 'unknown', stop: 'unknown' },
      file: { read: 'unknown', write: 'unknown', remove: 'unknown' },
    }
    const probes: Array<[string, string, () => Promise<unknown>]> = [
      ['ctl', 'osIdentity', () => this.ctl.osIdentity()],
      ['storage', 'volumes', () => this.storage.volumes()],
      ['task', 'overview', () => this.task.overview()],
      ['docker', 'list', () => this.docker.containers()],
    ]
    let model = ''
    let firmware = ''
    for (const [group, name, probe] of probes) {
      try {
        const value = await probe()
        capabilities[group]![name] = 'supported'
        if (group === 'ctl' && value && typeof value === 'object') {
          const identity = value as { model?: unknown; system_version?: unknown }
          model = String(identity.model || model)
          firmware = String(identity.system_version || firmware)
        }
      } catch (error) {
        capabilities[group]![name] = classifyProbe(error)
      }
    }
    return { model, firmware, capabilities }
  }

  /** Cheap connectivity + auth probe (prefers OS identity; falls back to task overview). */
  async ping(): Promise<{
    ok: true
    endpoint: string
    identity?: Record<string, unknown>
    overview?: Record<string, unknown>
    probe: 'osIdentity' | 'overview'
  }> {
    const endpoint = await this.connect()
    try {
      const identity = await this.ctl.osIdentity()
      return { ok: true, endpoint, identity, probe: 'osIdentity' }
    } catch {
      const overview = await this.task.overview()
      return { ok: true, endpoint, overview, probe: 'overview' }
    }
  }
}

export { SOCKET }
