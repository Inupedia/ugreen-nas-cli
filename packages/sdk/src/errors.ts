export type OpenCLIErrorOptions = {
  code?: string
  status?: number
  requestId?: string
  cause?: unknown
}

export class OpenCLIError extends Error {
  readonly code: string
  readonly status?: number
  readonly requestId?: string
  override readonly cause?: unknown

  constructor(message: string, options: OpenCLIErrorOptions = {}) {
    super(message)
    this.name = 'OpenCLIError'
    this.code = options.code ?? 'opencli_error'
    this.status = options.status
    this.requestId = options.requestId
    if (options.cause !== undefined) this.cause = options.cause
  }
}
