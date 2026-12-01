#!/usr/bin/env node
/**
 * Publish SDK, then CLI. A 409 for the same version is treated as already published
 * so a failed run can be retried safely. Does nothing when DRY_RUN=1.
 *
 * Auth: NPM_TOKEN (npm Trusted Publishing / OIDC can replace this later).
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { shouldPublish, tagVersion } from './release-policy.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true'
const token = process.env.NPM_TOKEN || process.env.NODE_AUTH_TOKEN || ''

function readVersion(rel) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'))
}

function npmView(name, version) {
  const result = spawnSync('npm', ['view', `${name}@${version}`, 'version', '--json'], {
    encoding: 'utf8',
    env: { ...process.env, npm_config_registry: 'https://registry.npmjs.org' },
  })
  return result.status === 0 && result.stdout.includes(version)
}

function ensurePublic(name, version) {
  const authEnv = {
    ...process.env,
    npm_config_registry: 'https://registry.npmjs.org',
    NODE_AUTH_TOKEN: token,
    NPM_TOKEN: token,
  }
  const access = spawnSync('npm', ['access', 'set', `status=public`, name], { encoding: 'utf8', env: authEnv })
  if (access.stdout) console.log(access.stdout)
  if (access.stderr) console.log(access.stderr)
  const view = spawnSync('npm', ['view', `${name}@${version}`, 'version'], {
    encoding: 'utf8',
    env: { ...process.env, NODE_AUTH_TOKEN: '', NPM_TOKEN: '', npm_config_registry: 'https://registry.npmjs.org' },
  })
  if (view.status !== 0 || !view.stdout.includes(version)) {
    console.error(view.stdout)
    console.error(view.stderr)
    console.error(`${name}@${version} is not publicly visible on registry.npmjs.org`)
    process.exit(1)
  }
}

function publish(rel) {
  const pkg = readVersion(rel)
  const args = ['publish', '--access', 'public', '--no-git-checks']
  if (dryRun) args.push('--dry-run')
  const result = spawnSync('pnpm', args, {
    cwd: join(root, rel.replace(/\/package\.json$/, '')),
    encoding: 'utf8',
    env: {
      ...process.env,
      npm_config_registry: 'https://registry.npmjs.org',
      NODE_AUTH_TOKEN: token,
      NPM_TOKEN: token,
    },
  })
  const output = `${result.stdout || ''}\n${result.stderr || ''}`
  console.log(output)
  if (result.status === 0) {
    if (!dryRun) ensurePublic(pkg.name, pkg.version)
    console.log(`${dryRun ? 'dry-run' : 'published'} ${pkg.name}@${pkg.version}`)
    return
  }
  const already = /EPUBLISHCONFLICT|previously published|cannot publish over/i.test(output)
  if (!dryRun && already && npmView(pkg.name, pkg.version)) {
    console.log(`${pkg.name}@${pkg.version} is already on npm; continuing`)
    return
  }
  console.error(output)
  process.exit(result.status || 1)
}

if (!dryRun && !token) {
  console.error('NPM_TOKEN is required to publish')
  process.exit(1)
}

const eventName = process.env.GITHUB_EVENT_NAME || (dryRun ? 'workflow_dispatch' : 'push')
const ref = process.env.GITHUB_REF || ''
if (process.env.GITHUB_ACTIONS === 'true' && !shouldPublish({ eventName, ref, dryRun })) {
  console.error('Refusing to publish. A real publish requires a version tag, passing tests, and dry_run=false.')
  process.exit(1)
}
if (!dryRun && process.env.GITHUB_ACTIONS === 'true') {
  const tagged = tagVersion(ref)
  const sdk = readVersion('packages/sdk/package.json')
  if (tagged !== sdk.version) {
    console.error(`Refusing to publish ${sdk.version} from tag ${ref}`)
    process.exit(1)
  }
}

publish('packages/sdk/package.json')
publish('packages/cli/package.json')
