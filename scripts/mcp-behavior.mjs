#!/usr/bin/env node
/**
 * Run the MCP repository's 88-tool behavior test.
 * That file is the only copy of the gateway cases. This repo does not reimplement them.
 * The test injects one backend function, so the same assertions cover whichever run()
 * the MCP service is constructed with. A live unc or SDK backend belongs next to createUnc().
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const mcp = resolve(process.env.UGREEN_MCP_DIR || join(here, '../../ugreen-nas-mcp'))
const testFile = join(mcp, 'test/catalog-behavior.test.js')
if (!existsSync(testFile)) {
  console.error('Set UGREEN_MCP_DIR to a checkout of ugreen-nas-mcp. Expected test/catalog-behavior.test.js.')
  process.exit(1)
}
const result = spawnSync(process.execPath, ['--test', testFile], { cwd: mcp, stdio: 'inherit' })
process.exit(result.status ?? 1)
