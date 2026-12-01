import { describe, expect, it } from 'vitest'
import { redactSecrets, redactValue } from './redact.js'

describe('redact', () => {
  it('redacts ugpoa tokens', () => {
    const s = 'token=ugpoa_v1.abcdef0123456789abcdef0123456789.supersecretvaluehere'
    expect(redactSecrets(s)).toContain('[REDACTED]')
    expect(redactSecrets(s)).not.toContain('supersecret')
  })

  it('redacts nested sensitive keys', () => {
    const out = redactValue({ token: 'ugpoa_v1.abc.def', ok: true }) as Record<string, unknown>
    expect(out.token).toBe('[REDACTED]')
    expect(out.ok).toBe(true)
  })
})
