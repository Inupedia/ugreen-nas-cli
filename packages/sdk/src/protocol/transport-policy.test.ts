import http from 'node:http'
import { describe, expect, it } from 'vitest'
import { OpenCLIError } from '../errors.js'
import { assertRedirectPolicy, headersForRedirect, OpenCLIClient } from './opencli.js'
import { isTrustedUgreenlinkHost, isUnsafeRelayAddress, resolveUgreenlinkId } from './endpoint.js'
import type { lookup as dnsLookup } from 'node:dns/promises'

describe('redirect policy', () => {
  it('refuses an HTTPS to HTTP downgrade', () => {
    expect(() => assertRedirectPolicy(new URL('https://nas.example'), new URL('http://nas.example'))).toThrow(OpenCLIError)
    try {
      assertRedirectPolicy(new URL('https://nas.example'), new URL('http://nas.example'))
    } catch (error) {
      expect((error as OpenCLIError).code).toBe('tls_downgrade')
    }
  })

  it('strips the token on a cross-origin redirect', () => {
    const headers = headersForRedirect(
      new URL('https://a.example'),
      new URL('https://b.example'),
      { Authorization: 'Bearer ugpoa_v1.test.secret' },
      false,
    )
    expect(headers.Authorization).toBeUndefined()
  })
})

describe('plaintext token transport', () => {
  it('refuses to send a token over HTTP unless opted in', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200)
      res.end('should-not-run')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    try {
      const client = new OpenCLIClient({
        endpoint: `http://127.0.0.1:${port}`,
        token: 'ugpoa_v1.test.secret',
      })
      await expect(
        client.call({
          socketId: 's',
          service: 'demo.Svc',
          method: 'Echo',
          request: {},
          catalog: { messages: {}, services: {}, enums: {} },
        }),
      ).rejects.toMatchObject({
        code: 'insecure_transport',
      })
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  })
})

describe('UGREENlink trust', () => {
  it('accepts only ug.link names', () => {
    expect(isTrustedUgreenlinkHost('nas01.cn79.ug.link')).toBe(true)
    expect(isTrustedUgreenlinkHost('evil.com')).toBe(false)
    expect(isTrustedUgreenlinkHost('ug.link')).toBe(false)
  })

  it('rejects private and loopback relay addresses', () => {
    expect(isUnsafeRelayAddress('127.0.0.1')).toBe(true)
    expect(isUnsafeRelayAddress('10.1.2.3')).toBe(true)
    expect(isUnsafeRelayAddress('192.168.1.1')).toBe(true)
    expect(isUnsafeRelayAddress('169.254.1.1')).toBe(true)
    expect(isUnsafeRelayAddress('::1')).toBe(true)
    expect(isUnsafeRelayAddress('1.1.1.1')).toBe(false)
  })

  it('rejects a relay outside ug.link and a private resolution', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ code: 200, data: { alias: 'nas01', relayDomain: 'evil.com' } }))
    await expect(resolveUgreenlinkId('nas01', { fetchImpl, verifyResolution: false })).rejects.toMatchObject({
      code: 'ugreenlink_untrusted',
    })

    const okFetch = async () =>
      new Response(JSON.stringify({ code: 200, data: { alias: 'nas01', relayDomain: 'cn79.ug.link' } }))
    const lookupImpl = (async () => ({ address: '127.0.0.1', family: 4 })) as unknown as typeof dnsLookup
    await expect(resolveUgreenlinkId('nas01', { fetchImpl: okFetch, lookupImpl })).rejects.toMatchObject({
      code: 'ugreenlink_untrusted',
    })
  })
})
