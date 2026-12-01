import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ProtoCatalog } from './types.js'

export type { ProtoCatalog, ProtoField, ProtoMessage, ProtoMethod, ProtoService } from './types.js'
export {
  MCP_PARITY,
  MCP_PARITY_COUNTS,
  type McpParityEntry,
  type McpParityStatus,
} from './mcp-parity.js'

const require = createRequire(import.meta.url)

let cached: ProtoCatalog | undefined

function resolveCatalogPath(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(here, '../data/catalog.json'),
    join(here, '../../data/catalog.json'),
    join(here, '../../../data/catalog.json'),
  ]
  for (const path of candidates) {
    try {
      readFileSync(path)
      return path
    } catch {
      /* try next */
    }
  }
  // Fallback for package consumers after publish
  return require.resolve('../../data/catalog.json')
}

/** Load the bundled OpenCLI protobuf catalog (extracted from UGOS binaries). */
export function loadCatalog(): ProtoCatalog {
  if (cached) return cached
  const path = resolveCatalogPath()
  cached = JSON.parse(readFileSync(path, 'utf8')) as ProtoCatalog
  return cached
}

export function resetCatalogCache(): void {
  cached = undefined
}
