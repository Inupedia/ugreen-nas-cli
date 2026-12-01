import { describe, expect, it } from 'vitest'
import { OpenCLIError } from './errors.js'
import { requireConfirmation } from './safety.js'

describe('requireConfirmation', () => {
  it('rejects an unconfirmed destructive call', () => {
    expect(() => requireConfirmation('R3', {}, 'file.remove')).toThrow(OpenCLIError)
    try {
      requireConfirmation('R3', {}, 'file.remove')
    } catch (error) {
      expect((error as OpenCLIError).code).toBe('confirmation_required')
    }
  })

  it('allows confirm and dry-run', () => {
    expect(() => requireConfirmation('R2', { confirm: true }, 'file.write')).not.toThrow()
    expect(() => requireConfirmation('R3', { dryRun: true }, 'file.remove')).not.toThrow()
  })
})
