#!/usr/bin/env node
/**
 * Pack both packages and install them in a fresh temp directory, then import the SDK
 * and run `ugreen-nas --version`. Proves the published tarball, not the workspace, runs.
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

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) {
    console.error(result.stdout)
    console.error(result.stderr)
    process.exit(result.status || 1)
  }
  return result.stdout
}

try {
  mkdirSync(packDir, { recursive: true })
  mkdirSync(installDir, { recursive: true })
  run('pnpm', ['--filter', '@inupedia/ugreen-nas-sdk', 'pack', '--pack-destination', packDir], root)
  run('pnpm', ['--filter', '@inupedia/ugreen-nas-cli', 'pack', '--pack-destination', packDir], root)
  const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz')).sort()
  if (tarballs.length !== 2) {
    console.error('expected two tarballs, got', tarballs)
    process.exit(1)
  }
  const cliPkg = JSON.parse(readFileSync(join(root, 'packages/cli/package.json'), 'utf8'))
  run('npm', ['init', '-y'], installDir)
  run('npm', ['install', ...tarballs.map((name) => join(packDir, name))], installDir)
  const imported = run(
    'node',
    ['--input-type=module', '-e', "import { SDK_VERSION } from '@inupedia/ugreen-nas-sdk'; if (!SDK_VERSION) process.exit(2); console.log(SDK_VERSION)"],
    installDir,
  ).trim()
  if (imported !== cliPkg.version) {
    console.error(`installed SDK_VERSION ${imported} != ${cliPkg.version}`)
    process.exit(1)
  }
  const version = run('npx', ['--no-install', 'ugreen-nas', '--version'], installDir).trim()
  if (!version.includes(cliPkg.version)) {
    console.error('CLI --version did not report', cliPkg.version, 'got', version)
    process.exit(1)
  }
  console.log(`pack install ok: sdk ${imported}, cli ${version}`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
