#!/usr/bin/env node
/**
 * Smoke-test local tarballs, or install the exact release from the public registry
 * with an empty npm config and cache.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'ugreen-pack-'))
const packDir = join(scratch, 'pack')
const installDir = join(scratch, 'install')
const fromRegistry = process.argv.includes('--registry')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(npm_config_.*|npm_token|node_auth_token)$/i.test(key),
))
const npmConfig = [
  '--registry=https://registry.npmjs.org',
  `--userconfig=${join(scratch, 'user.npmrc')}`,
  `--globalconfig=${join(scratch, 'global.npmrc')}`,
  `--cache=${join(scratch, 'cache')}`,
]

function run(cmd, args, cwd, options = {}) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', ...options })
  if (result.status !== 0) {
    console.error(result.stdout)
    console.error(result.stderr)
    throw result.error ?? new Error(`${cmd} exited with status ${result.status}`)
  }
  return result.stdout
}

try {
  mkdirSync(installDir, { recursive: true })
  const sdkPkg = JSON.parse(readFileSync(join(root, 'packages/sdk/package.json'), 'utf8'))
  const cliPkg = JSON.parse(readFileSync(join(root, 'packages/cli/package.json'), 'utf8'))
  let packages = [`${sdkPkg.name}@${sdkPkg.version}`, `${cliPkg.name}@${cliPkg.version}`]
  if (!fromRegistry) {
    mkdirSync(packDir, { recursive: true })
    for (const { name } of [sdkPkg, cliPkg]) {
      run('pnpm', ['--filter', name, 'pack', '--pack-destination', packDir], root)
    }
    const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz')).sort()
    if (tarballs.length !== 2) throw new Error(`Expected two tarballs, got ${tarballs.length}`)
    packages = tarballs.map((name) => join(packDir, name))
  }
  run('npm', ['init', '-y', ...npmConfig], installDir, { env })
  run('npm', ['install', '--save-exact', '--no-audit', '--no-fund', ...npmConfig, ...packages], installDir, { env })
  const imported = run(
    'node',
    ['--input-type=module', '-e', "import { SDK_VERSION } from '@inupedia/ugreen-nas-sdk'; if (!SDK_VERSION) process.exit(2); console.log(SDK_VERSION)"],
    installDir,
  ).trim()
  if (imported !== sdkPkg.version) throw new Error(`Installed SDK_VERSION ${imported} != ${sdkPkg.version}`)
  const cliBin = join(installDir, 'node_modules', cliPkg.name, cliPkg.bin['ugreen-nas'])
  const version = run('node', [cliBin, '--version'], installDir).trim()
  if (version !== cliPkg.version) throw new Error(`Installed CLI version ${version} != ${cliPkg.version}`)
  console.log(`${fromRegistry ? 'anonymous registry' : 'local tarball'} install ok: sdk ${imported}, cli ${version}`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
