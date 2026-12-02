import { describe, expect, it } from 'vitest'
import { detectUgreenlinkId, normalizeEndpoint } from './endpoint.js'

describe('endpoint', () => {
  it('defaults bare IP to https://ip:9443', () => {
    expect(normalizeEndpoint('192.168.1.10')).toBe('https://192.168.1.10:9443')
  })

  it('strips /desktop UI suffix', () => {
    expect(normalizeEndpoint('https://nas.example/desktop/?os=ugospro')).toBe('https://nas.example')
  })

  it('rejects endpoint user info', () => {
    expect(() => normalizeEndpoint('https://user:password@nas.example')).toThrow(/Invalid NAS endpoint/)
  })

  it('detects ug.link short ids', () => {
    expect(detectUgreenlinkId('https://ug.link/myNas01')).toEqual({ alias: 'myNas01', kind: 'short' })
  })

  it('detects bare ugreenlink ids', () => {
    // URL hostname is lowercased by the WHATWG URL parser
    expect(detectUgreenlinkId('myNas01')).toEqual({ alias: 'mynas01', kind: 'bare' })
  })

  it('does not treat FQDN as ugreenlink', () => {
    expect(detectUgreenlinkId('nas.local')).toBeNull()
  })
})
