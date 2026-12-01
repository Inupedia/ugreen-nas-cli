import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

function readPackageVersion(): string {
  const require = createRequire(import.meta.url)
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), '../package.json'),
    join(dirname(fileURLToPath(import.meta.url)), '../../package.json'),
  ]
  for (const path of candidates) {
    try {
      const pkg = JSON.parse(readFileSync(path, 'utf8')) as { name?: string; version?: string }
      if (pkg.name === '@inupedia/ugreen-nas-sdk' && pkg.version) return pkg.version
    } catch {
      /* next */
    }
  }
  try {
    return require('../package.json').version as string
  } catch {
    return '0.0.0'
  }
}

export const SDK_VERSION = readPackageVersion()
export const SDK_USER_AGENT = `ugreen-nas-sdk/${SDK_VERSION}`
