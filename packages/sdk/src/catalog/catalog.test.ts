import { describe, expect, it } from 'vitest'
import { loadCatalog } from './index.js'
import { methodSchema } from '../protocol/protobuf.js'

describe('bundled catalog', () => {
  it('loads services and messages', () => {
    const catalog = loadCatalog()
    expect(Object.keys(catalog.services || {}).length).toBeGreaterThan(20)
    expect(Object.keys(catalog.messages || {}).length).toBeGreaterThan(100)
  })

  it('includes GetOsIdentity', () => {
    const catalog = loadCatalog()
    const schema = methodSchema(catalog, 'ctlserv.Internal', 'GetOsIdentity')
    expect(schema.inputType).toBeTruthy()
    expect(schema.outputType).toBeTruthy()
  })
})
