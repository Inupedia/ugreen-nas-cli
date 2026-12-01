import { describe, expect, it } from 'vitest'
import { resolveCredentials } from './config.js'

describe('resolveCredentials', () => {
  it('prefers env uglink + token', () => {
    const prev = {
      token: process.env.UGREEN_NAS_TOKEN,
      id: process.env.UGREEN_NAS_UGLINK_ID,
      url: process.env.UGREEN_NAS_URL,
    }
    process.env.UGREEN_NAS_TOKEN = 'ugpoa_v1.test.secret'
    process.env.UGREEN_NAS_UGLINK_ID = 'testid'
    delete process.env.UGREEN_NAS_URL
    try {
      const creds = resolveCredentials()
      expect(creds.endpoint).toBe('testid')
      expect(creds.source).toBe('env')
      expect(creds.token).toBe('ugpoa_v1.test.secret')
    } finally {
      if (prev.token === undefined) delete process.env.UGREEN_NAS_TOKEN
      else process.env.UGREEN_NAS_TOKEN = prev.token
      if (prev.id === undefined) delete process.env.UGREEN_NAS_UGLINK_ID
      else process.env.UGREEN_NAS_UGLINK_ID = prev.id
      if (prev.url === undefined) delete process.env.UGREEN_NAS_URL
      else process.env.UGREEN_NAS_URL = prev.url
    }
  })
})
