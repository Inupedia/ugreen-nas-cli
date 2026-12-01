import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../client.js'
import { RPC_METHODS } from '../generated/methods.js'
import { socketForService } from '../rpc.js'
import { loadCatalog } from './index.js'
import { methodSchema } from '../protocol/protobuf.js'

describe('bundled catalog', () => {
  it('loads services and messages', () => {
    const catalog = loadCatalog()
    expect(Object.keys(catalog.services || {}).length).toBeGreaterThan(20)
    expect(Object.keys(catalog.messages || {}).length).toBeGreaterThan(100)
  })

  it('indexes every catalog method without exposing an unknown service socket', () => {
    const catalog = loadCatalog()
    let count = 0
    for (const service of Object.values(catalog.services || {})) count += Object.keys(service.methods || {}).length
    expect(Object.keys(RPC_METHODS)).toHaveLength(count)
    expect(socketForService('filemgr.Filemgr')).toBe('ugreen.filemgr.internal.grpc')
    const client = new UgreenNasClient({ endpoint: 'https://nas.example', token: 'ugpoa_v1.test.secret' })
    expect(() => client.rpc.call('missing.Service', 'Nope')).toThrow(/unknown_rpc|Unknown RPC/)
    expect(() => client.rpc.call('photo.Photo', 'GetPictureOptions')).toThrow(/unknown_socket|socketId/)
    client.close()
  })

  it('includes GetOsIdentity', () => {
    const catalog = loadCatalog()
    const schema = methodSchema(catalog, 'ctlserv.Internal', 'GetOsIdentity')
    expect(schema.inputType).toBeTruthy()
    expect(schema.outputType).toBeTruthy()
  })
})
