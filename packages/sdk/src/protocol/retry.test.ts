import { describe, expect, it } from 'vitest'
import { adaptConcurrency, retryBackoffMs, retryBudget } from './retry.js'

describe('retry policy', () => {
  it('keeps non-idempotent calls to a single attempt', () => {
    expect(retryBudget(false, 3, true)).toBe(1)
    expect(retryBudget(undefined, undefined, true)).toBe(1)
  })

  it('lets retry 0 disable the relay extra attempt', () => {
    expect(retryBudget(true, 0, true)).toBe(1)
    expect(retryBudget(true, undefined, true)).toBe(2)
    expect(retryBudget(true, 2, false)).toBe(2)
  })

  it('grows the delay and keeps it inside the jitter window', () => {
    expect(retryBackoffMs(0, () => 0)).toBe(100)
    expect(retryBackoffMs(0, () => 0.999)).toBe(199)
    expect(retryBackoffMs(2, () => 0)).toBe(400)
    expect(retryBackoffMs(8, () => 0)).toBe(1000)
  })

  it('halves remote concurrency after two transport errors and restores it after successes', () => {
    const once = adaptConcurrency({ limit: 4, configured: 4, consecutiveErrors: 0, consecutiveSuccesses: 0 }, 'transport')
    expect(once.changed).toBe(false)
    const twice = adaptConcurrency(once, 'transport')
    expect(twice.limit).toBe(2)
    const again = adaptConcurrency(adaptConcurrency(twice, 'transport'), 'transport')
    expect(again.limit).toBe(1)
    let state = { ...again, changed: false }
    for (let i = 0; i < 3; i++) state = adaptConcurrency(state, 'success')
    expect(state.limit).toBe(1)
    expect(adaptConcurrency(state, 'success').limit).toBe(2)
  })
})
