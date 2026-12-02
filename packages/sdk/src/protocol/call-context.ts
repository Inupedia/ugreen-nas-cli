import { AsyncLocalStorage } from 'node:async_hooks'

const rpcCallContext = new AsyncLocalStorage<{ signal?: AbortSignal }>()

/** Prefer an explicit AbortSignal, otherwise the signal installed by `withRpcSignal`. */
export function inheritSignal(explicit?: AbortSignal): AbortSignal | undefined {
  return explicit ?? rpcCallContext.getStore()?.signal
}

/**
 * Bind `signal` to SDK calls made by `run`, including domain methods that do not
 * take a signal argument. Nested calls keep the innermost signal.
 */
export function withRpcSignal<T>(signal: AbortSignal | undefined, run: () => T): T {
  if (!signal) return run()
  return rpcCallContext.run({ signal }, run)
}
