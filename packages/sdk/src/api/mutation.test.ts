import { describe, expect, it } from 'vitest'
import type { UgreenNasClient } from '../client.js'
import { FileApi } from './file.js'
import { AppApi } from './app.js'

describe('mutation confirmation', () => {
  const file = new FileApi({} as UgreenNasClient)
  const app = new AppApi({} as UgreenNasClient)

  it('requires confirm before an overwrite upload reaches the network', async () => {
    await expect(file.upload('/docs/a.txt', 'hello', { onConflict: 'replace' })).rejects.toMatchObject({
      code: 'confirmation_required',
    })
  })

  it('requires confirm for rename, copy, quota, and tag deletion', () => {
    expect(() => file.rename('/docs/a.txt', 'b.txt')).toThrow(/confirmation_required|risk R2/)
    expect(() => file.copyOrMove('/docs/a.txt', '/docs/b.txt', false)).toThrow(/file.copy/)
    expect(() => file.setQuota('/docs', 10)).toThrow(/file.setQuota/)
    expect(() => file.deleteTag(1)).toThrow(/file.deleteTag/)
    expect(() => file.deleteFileTag('/docs/a.txt', 1)).toThrow(/file.deleteFileTag/)
  })

  it('requires confirm before installing or updating an app', () => {
    expect(() => app.installStream({ app_id: 'demo' })).toThrow(/app.install/)
    expect(() => app.updateStream({ app_id: 'demo' })).toThrow(/app.update/)
  })
})
