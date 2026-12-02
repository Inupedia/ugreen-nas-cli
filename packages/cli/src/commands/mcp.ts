import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Command } from 'commander'

function findMcpEntry(): string | undefined {
  const fromEnv = process.env.UGREEN_NAS_MCP_ENTRY
  if (fromEnv && existsSync(fromEnv)) return resolve(fromEnv)
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, 'ugreen-nas-mcp', 'src', 'main.js')
    if (existsSync(candidate)) return candidate
    dir = dirname(dir)
  }
  return undefined
}

export function registerMcpCommand(program: Command): void {
  program
    .command('mcp')
    .description('Start ugreen-nas-mcp. The server uses the SDK unless UGREEN_MCP_BACKEND=unc')
    .argument('[mode]', 'direct, serve, admin-key, or stdio')
    .argument('[target]', 'Optional stdio MCP URL')
    .action((mode: string | undefined, target: string | undefined) => {
      const entry = findMcpEntry()
      if (!entry) {
        process.stderr.write('Set UGREEN_NAS_MCP_ENTRY to ugreen-nas-mcp/src/main.js.\n')
        process.exit(1)
      }
      const args = [entry, ...(mode ? [mode] : []), ...(target ? [target] : [])]
      const child = spawn(process.execPath, args, {
        stdio: 'inherit',
        env: process.env,
      })
      child.on('exit', (code) => process.exit(code ?? 1))
      child.on('error', () => process.exit(1))
    })
}
