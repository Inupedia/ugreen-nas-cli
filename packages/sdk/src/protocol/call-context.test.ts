import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../client.js'
import { withRpcSignal } from './call-context.js'

describe('RPC abort context', () => {
  it('applies withRpcSignal to a domain method that does not take a signal', async () => {
    const client = new UgreenNasClient({ endpoint: 'https://nas.example:9443', token: 'ugpoa_v1.fixture' })
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    client.transport.call = (async (options: { signal?: AbortSignal }) => {
      seen = options.signal
      return { value: { model: 'fixture' }, raw: Buffer.alloc(0), headers: {} }
    }) as unknown as typeof client.transport.call
    await withRpcSignal(controller.signal, () => client.ctl.osIdentity())
    expect(seen).toBe(controller.signal)
  })
})
