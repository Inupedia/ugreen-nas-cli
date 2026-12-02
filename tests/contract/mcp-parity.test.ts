import { describe, expect, it } from 'vitest'
import { UgreenNasClient } from '../../packages/sdk/src/index.js'
import {
  MCP_PARITY,
  MCP_PARITY_COUNTS,
  type McpParityStatus,
} from '../../packages/sdk/src/catalog/mcp-parity.js'

const ALLOWED: McpParityStatus[] = ['implemented', 'partial', 'missing']

const DEFAULT_MCP_TOOLS = [
  'nas_doctor',
  'nas_ctl_os_identity',
  'nas_taskmgr_overview',
  'nas_storage_disk_ls',
  'nas_storage_pool_ls',
  'nas_storage_volume_ls',
] as const

describe('MCP catalog parity data', () => {
  it('covers all 88 MCP gateway tools', () => {
    expect(MCP_PARITY_COUNTS.total).toBe(88)
    expect(MCP_PARITY).toHaveLength(88)
  })

  it('has unique ids', () => {
    const ids = MCP_PARITY.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('only uses allowed status values', () => {
    for (const entry of MCP_PARITY) {
      expect(ALLOWED).toContain(entry.status)
    }
  })

  it('default MCP tools have SDK coverage', () => {
    for (const id of DEFAULT_MCP_TOOLS) {
      const entry = MCP_PARITY.find((e) => e.id === id)
      expect(entry, `missing parity row for ${id}`).toBeDefined()
      expect(entry!.sdkPath, `${id} should map to an SDK method`).toBeTruthy()
      expect(entry!.status).not.toBe('missing')
    }
  })

  it('resolves every implemented mapping to a callable SDK method', () => {
    const client = new UgreenNasClient({ endpoint: 'https://localhost:9443', token: 'fixture' })
    try {
      for (const { id, sdkPath, status } of MCP_PARITY) {
        if (status !== 'implemented') continue
        expect(sdkPath, id).toBeTruthy()
        const [group, method] = sdkPath!.split('.')
        const api = group === 'client' ? client : Reflect.get(client, group!)
        expect(api && Reflect.get(api, method!), `${id} → ${sdkPath}`).toBeTypeOf('function')
      }
    } finally { client.close() }
  })

  it('summary counts match entries', () => {
    const tallies = { implemented: 0, partial: 0, missing: 0 }
    for (const e of MCP_PARITY) tallies[e.status]++
    expect(tallies).toEqual({
      implemented: MCP_PARITY_COUNTS.implemented,
      partial: MCP_PARITY_COUNTS.partial,
      missing: MCP_PARITY_COUNTS.missing,
    })
  })
})
