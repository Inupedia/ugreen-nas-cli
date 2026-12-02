/** Retry budget, backoff, and remote concurrency adjustment. Non-idempotent calls stay at one attempt. */

export function isRetryableTransportCode(code: string): boolean {
  return code === 'timeout' || code === 'network'
}

/**
 * How many times `call` may hit the network.
 * `retry: 0` is one attempt and skips the extra UGREENlink attempt.
 * Any other idempotent call keeps one extra attempt on a relay.
 */
export function retryBudget(idempotent: boolean | undefined, retry: number | undefined, relay: boolean): number {
  if (idempotent !== true) return 1
  if (retry === 0) return 1
  const requested = Math.min(3, Math.max(1, Number.isFinite(retry) ? Math.floor(retry as number) : 1))
  return requested + (relay ? 1 : 0)
}

/** Exponential delay with jitter. `attempt` is the number of failures already seen, starting at 0. */
export function retryBackoffMs(attempt: number, random: () => number = Math.random): number {
  const exponent = Math.max(0, Math.min(Math.floor(attempt), 5))
  const base = Math.min(1_000, 100 * 2 ** exponent)
  const jitter = Math.floor(random() * base)
  return base + jitter
}

export type ConcurrencyState = {
  limit: number
  configured: number
  consecutiveErrors: number
  consecutiveSuccesses: number
}

/** Halve the remote limit after two transport failures. Step back toward the configured cap after four successes. */
export function adaptConcurrency(state: ConcurrencyState, outcome: 'success' | 'transport'): ConcurrencyState & { changed: boolean } {
  if (outcome === 'transport') {
    const consecutiveErrors = state.consecutiveErrors + 1
    if (consecutiveErrors >= 2 && state.limit > 1) {
      return {
        limit: Math.max(1, Math.floor(state.limit / 2)),
        configured: state.configured,
        consecutiveErrors: 0,
        consecutiveSuccesses: 0,
        changed: true,
      }
    }
    return {
      limit: state.limit,
      configured: state.configured,
      consecutiveErrors,
      consecutiveSuccesses: 0,
      changed: false,
    }
  }
  const consecutiveSuccesses = state.consecutiveSuccesses + 1
  if (consecutiveSuccesses >= 4 && state.limit < state.configured) {
    return {
      limit: state.limit + 1,
      configured: state.configured,
      consecutiveErrors: 0,
      consecutiveSuccesses: 0,
      changed: true,
    }
  }
  return {
    limit: state.limit,
    configured: state.configured,
    consecutiveErrors: 0,
    consecutiveSuccesses,
    changed: false,
  }
}
