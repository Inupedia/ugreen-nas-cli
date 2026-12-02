#!/usr/bin/env node
/** Pack with pnpm to resolve workspace dependencies, then publish with npm's OIDC client. */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { shouldPublish, tagVersion } from './release-policy.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true'
const ref = process.env.GITHUB_REF || ''
const sdk = JSON.parse(readFileSync(join(root, 'packages/sdk/package.json'), 'utf8'))
const cli = JSON.parse(readFileSync(join(root, 'packages/cli/package.json'), 'utf8'))

if (!dryRun) {
  if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ||
      process.env.NPM_TOKEN || process.env.NODE_AUTH_TOKEN) {
    throw new Error('Publishing requires GitHub Actions OIDC with no npm token configured.')
  }
  if (!shouldPublish({ eventName: process.env.GITHUB_EVENT_NAME, ref, dryRun }) || tagVersion(ref) !== sdk.version || sdk.version !== cli.version) {
    throw new Error('Publishing requires a version tag matching both package manifests.')
  }
}

const scratch = mkdtempSync(join(tmpdir(), 'ugreen-publish-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(npm_config_.*|npm_token|node_auth_token)$/i.test(key),
))
const npmConfig = [
  '--registry=https://registry.npmjs.org',
  `--userconfig=${join(scratch, 'user.npmrc')}`,
  `--globalconfig=${join(scratch, 'global.npmrc')}`,
  `--cache=${join(scratch, 'cache')}`,
]

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' })
  if (result.error) throw result.error
  return result
}

async function verifyPublicSdk(spec) {
  // SDK visibility must be confirmed before publishing a CLI that needs this exact version.
  const anonymousEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !/^actions_id_token_/i.test(key)))
  for (let attempt = 0; attempt < 11; attempt++) {
    const check = spawnSync('npm', ['pack', spec, '--dry-run', '--prefer-online', ...npmConfig], {
      cwd: scratch, env: anonymousEnv, encoding: 'utf8',
    })
    if (check.error) throw check.error
    if (check.status === 0) return
    if (attempt < 10) await delay(30_000)
  }
  throw new Error(`${spec} is still unavailable to anonymous npm clients. Rerun after the SDK is visible.`)
}

try {
  for (const { name, version } of [sdk, cli]) {
    const spec = `${name}@${version}`
    const filename = `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`
    const pack = run('pnpm', ['--filter', name, 'pack', '--pack-destination', scratch], root)
    if (pack.status !== 0 || !readdirSync(scratch).includes(filename)) {
      throw new Error(`Could not pack ${spec}\n${pack.stderr}`)
    }
    if (!dryRun) {
      const published = run('npm', ['view', spec, 'version', '--prefer-online', ...npmConfig], scratch)
      if (published.status === 0 && published.stdout.trim() === version) {
        console.log(`${spec} is already public`)
        if (name === sdk.name) await verifyPublicSdk(spec)
        continue
      }
    }
    const args = ['publish', join(scratch, filename), '--access=public', ...npmConfig]
    args.push(dryRun ? '--dry-run' : '--provenance')
    const publish = run('npm', args, scratch)
    if (publish.status !== 0) throw new Error(`Could not publish ${spec}\n${publish.stderr}`)
    console.log(publish.stdout.trim())
    if (!dryRun && name === sdk.name) await verifyPublicSdk(spec)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
