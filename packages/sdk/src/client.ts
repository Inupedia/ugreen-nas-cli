import { loadCatalog } from './catalog/index.js'
import type { ProtoCatalog } from './catalog/types.js'
import { OpenCLIClient, type OpenCLIClientOptions, unwrapOpenCLIResult } from './protocol/opencli.js'
import { SOCKET } from './sockets.js'
import { AppApi } from './api/app.js'
import { CtlApi } from './api/ctl.js'
import { DockerApi } from './api/docker.js'
import { DownloadApi } from './api/download.js'
import { FileApi } from './api/file.js'
import { SearchApi } from './api/search.js'
import { StorageApi } from './api/storage.js'
import { TaskApi } from './api/task.js'

export type UgreenNasClientOptions = OpenCLIClientOptions & {
  catalog?: ProtoCatalog
}

/**
 * High-level typed facade over OpenCLI.
 * Domain modules share one transport client (connection reuse).
 */
export class UgreenNasClient {
  readonly transport: OpenCLIClient
  readonly catalog: ProtoCatalog
  readonly file: FileApi
  readonly storage: StorageApi
  readonly task: TaskApi
  readonly app: AppApi
  readonly docker: DockerApi
  readonly download: DownloadApi
  readonly ctl: CtlApi
  readonly search: SearchApi

  constructor(options: UgreenNasClientOptions) {
    this.catalog = options.catalog ?? loadCatalog()
    this.transport = new OpenCLIClient(options)
    this.file = new FileApi(this)
    this.storage = new StorageApi(this)
    this.task = new TaskApi(this)
    this.app = new AppApi(this)
    this.docker = new DockerApi(this)
    this.download = new DownloadApi(this)
    this.ctl = new CtlApi(this)
    this.search = new SearchApi(this)
  }

  get endpoint(): string {
    return this.transport.endpoint
  }

  get tlsMode() {
    return this.transport.tlsMode
  }

  async connect(): Promise<string> {
    return this.transport.ensureEndpoint()
  }

  async call(
    socketId: string,
    service: string,
    method: string,
    request: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const result = await this.transport.call({
      socketId,
      service,
      method,
      request,
      catalog: this.catalog,
    })
    return unwrapOpenCLIResult(result)
  }

  async callStream(
    socketId: string,
    service: string,
    method: string,
    request: Record<string, unknown> = {},
    timeoutMs?: number,
    moreRequests?: Record<string, unknown>[],
  ): Promise<Record<string, unknown>[]> {
    return this.transport.callStream({
      socketId,
      service,
      method,
      request,
      catalog: this.catalog,
      timeoutMs,
      moreRequests,
    })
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
