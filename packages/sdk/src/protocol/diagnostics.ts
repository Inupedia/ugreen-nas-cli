/** Opt-in diagnostic events. Payloads never include tokens, headers, or request bodies. */

export type RequestStartEvent = {
  id: string
  service: string
  method: string
  socketId: string
  attempt: number
  queueMs: number
}

export type RequestCompleteEvent = {
  id: string
  service: string
  method: string
  ok: boolean
  code?: string
  durationMs: number
  queueMs: number
  attempts: number
  bytesOut: number
  bytesIn: number
  dnsMs?: number
  tlsMs?: number
  endpointHost: string
  resolvedAddress?: string
  effectiveConcurrency: number
}

export type RequestRetryEvent = {
  id: string
  service: string
  method: string
  attempt: number
  code: string
  delayMs: number
}

export type RelayRefreshEvent = {
  previousHost: string
  nextHost?: string
  reason: 'transport' | 'resolved'
}

export type TransportErrorEvent = {
  id: string
  service: string
  method: string
  code: string
  message: string
}

export type DiagnosticListenerMap = {
  'request:start': (event: RequestStartEvent) => void
  'request:complete': (event: RequestCompleteEvent) => void
  'request:retry': (event: RequestRetryEvent) => void
  'relay:refresh': (event: RelayRefreshEvent) => void
  'transport:error': (event: TransportErrorEvent) => void
}

export type DiagnosticEvent = keyof DiagnosticListenerMap
