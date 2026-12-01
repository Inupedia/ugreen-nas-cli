#!/usr/bin/env node
/**
 * Preflight for npm publish: versions agree, the tag matches, and dist artifacts exist.
 * Does not publish.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
function readPkg(rel) {
  return JSON.parse(readFileSync(join(root, rel), 'utf8'))
}

const sdk = readPkg('packages/sdk/package.json')
const cli = readPkg('packages/cli/package.json')
const failures = []

if (sdk.version !== cli.version) failures.push(`SDK ${sdk.version} and CLI ${cli.version} versions differ`)
const dep = cli.dependencies?.['@inupedia/ugreen-nas-sdk']
if (dep !== 'workspace:*' && dep !== sdk.version) {
  failures.push(`CLI depends on @inupedia/ugreen-nas-sdk@${dep}, expected workspace:* or ${sdk.version}`)
}

for (const file of [
  'packages/sdk/dist/index.js',
  'packages/sdk/dist/index.d.ts',
  'packages/sdk/dist/data/catalog.json',
  'packages/cli/dist/bin.js',
]) {
  if (!existsSync(join(root, file))) failures.push(`missing build artifact ${file}`)
}

const tag = process.env.GITHUB_REF || ''
if (tag.startsWith('refs/tags/v')) {
  const tagged = tag.slice('refs/tags/v'.length)
  if (tagged !== sdk.version) failures.push(`git tag v${tagged} does not match package version ${sdk.version}`)
}

if (failures.length) {
  console.error('Release preflight failed:')
  for (const failure of failures) console.error(' - ' + failure)
  process.exit(1)
}
console.log(`Release preflight ok: ${sdk.name}@${sdk.version}, ${cli.name}@${cli.version}`)
