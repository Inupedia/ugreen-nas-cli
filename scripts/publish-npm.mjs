#!/usr/bin/env node
/**
 * Publish SDK, then CLI. A 409 is "already published" only when an anonymous
 * `npm view` can see that version. Does nothing when DRY_RUN=1.
 *
 * GitHub Actions publishes with Trusted Publishing (OIDC). NPM_TOKEN is a legacy
 * fallback: a bypass-2FA granular token can stage a version and then cannot
 * change package access.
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
  const view = spawnSync('npm', ['view', `${name}@${version}`, 'version'], {
    encoding: 'utf8',
    env: { ...process.env, NODE_AUTH_TOKEN: '', NPM_TOKEN: '', npm_config_registry: 'https://registry.npmjs.org' },
  })
  if (view.status === 0 && view.stdout.includes(version)) return
  console.error(view.stdout)
  console.error(view.stderr)
  console.error(`${name}@${version} is not anonymously installable from registry.npmjs.org.`)
  console.error('If npm stage list shows this version, approve it with 2FA: npm stage approve <id>.')
  console.error('Trusted Publishing for the next release: npmjs package settings, GitHub Actions,')
  console.error('organization Inupedia, repository ugreen-nas-cli, workflow release.yml, environment npm-publish, allow npm publish.')
  process.exit(1)
}

function publish(rel) {
  const pkg = readVersion(rel)
  const args = ['publish', '--access', 'public', '--no-git-checks']
  if (process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) args.push('--provenance')
  if (dryRun) args.push('--dry-run')
  const env = { ...process.env, npm_config_registry: 'https://registry.npmjs.org' }
  if (token) {
    env.NODE_AUTH_TOKEN = token
    env.NPM_TOKEN = token
  }
  const result = spawnSync('pnpm', args, {
    cwd: join(root, rel.replace(/\/package\.json$/, '')),
    encoding: 'utf8',
    env,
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

const oidc = Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
if (!dryRun && !token && !oidc) {
  console.error('Refusing to publish. Configure npm Trusted Publishing (OIDC) or set NPM_TOKEN.')
  process.exit(1)
}
if (!dryRun && token && oidc) {
  console.error('OIDC is available. Unset NPM_TOKEN so publish does not use a bypass-2FA token.')
  process.exit(1)
}
if (!dryRun && oidc) {
  console.log('Publishing with GitHub OIDC trusted publishing')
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
