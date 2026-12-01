import { describe, expect, it } from 'vitest'
import { decodeMessage, encodeMessage, methodSchema } from './protobuf.js'
import type { ProtoCatalog } from '../catalog/types.js'

const catalog: ProtoCatalog = {
  messages: {
    'demo.Req': {
      fields: [
        { name: 'path', number: 1, type: 'STRING' },
        { name: 'limit', number: 2, type: 'INT32' },
        { name: 'flags', number: 3, type: 'BOOL' },
      ],
    },
    'demo.Resp': {
      fields: [
        { name: 'path', number: 1, type: 'STRING' },
        { name: 'size', number: 2, type: 'INT64' },
      ],
    },
  },
  enums: {},
  services: {
    'demo.Svc': {
      methods: {
        Stat: { input: 'demo.Req', output: 'demo.Resp' },
      },
    },
  },
}

describe('protobuf codec', () => {
  it('round-trips a simple message', () => {
    const encoded = encodeMessage(catalog, 'demo.Req', { path: '/volume1', limit: 10, flags: true })
    const decoded = decodeMessage(catalog, 'demo.Req', encoded)
    expect(decoded).toEqual({ path: '/volume1', limit: 10, flags: true })
  })

  it('resolves method schema', () => {
    expect(methodSchema(catalog, 'demo.Svc', 'Stat')).toEqual({
      method: { input: 'demo.Req', output: 'demo.Resp' },
      inputType: 'demo.Req',
      outputType: 'demo.Resp',
    })
  })

  it('fails fast on unknown message', () => {
    expect(() => encodeMessage(catalog, 'demo.Missing', {})).toThrow(/unknown message/)
  })
})
