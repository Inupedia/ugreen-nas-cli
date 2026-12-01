import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

function readVersion(): string {
  const path = join(dirname(fileURLToPath(import.meta.url)), '../../package.json')
  const pkg = JSON.parse(readFileSync(path, 'utf8')) as { version?: string }
  return pkg.version || '0.0.0'
}

export const CLI_VERSION = readVersion()
export const CLI_USER_AGENT = `ugreen-nas-cli/${CLI_VERSION}`
