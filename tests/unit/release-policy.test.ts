import { describe, expect, it } from 'vitest'
import { shouldPublish, tagVersion } from '../../scripts/release-policy.mjs'

describe('release policy', () => {
  it('publishes a pushed version tag and a manual run only when dry-run is off', () => {
    expect(shouldPublish({ eventName: 'push', ref: 'refs/tags/v0.2.0', dryRun: false })).toBe(true)
    expect(shouldPublish({ eventName: 'workflow_dispatch', ref: 'refs/tags/v0.2.0', dryRun: true })).toBe(false)
    expect(shouldPublish({ eventName: 'workflow_dispatch', ref: 'refs/tags/v0.2.0', dryRun: false })).toBe(true)
    expect(shouldPublish({ eventName: 'workflow_dispatch', ref: 'refs/heads/main', dryRun: false })).toBe(false)
    expect(tagVersion('refs/tags/v0.2.0')).toBe('0.2.0')
  })
})
