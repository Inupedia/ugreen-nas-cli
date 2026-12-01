import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(fileURLToPath(import.meta.url))
const bin = join(root, 'bin.ts')

function run(args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', bin, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  })
}

describe('CLI help contract', () => {
  it('shows top-level help with core command groups', () => {
    const r = run(['--help'])
    expect(r.status).toBe(0)
    const out = r.stdout
    for (const name of ['auth', 'ping', 'doctor', 'ctl', 'file', 'search', 'storage', 'task', 'docker', 'app', 'download', 'network']) {
      expect(out).toContain(name)
    }
  })

  it('shows file ls help', () => {
    const r = run(['file', 'ls', '--help'])
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/--root/)
  })

  it('shows confirmation flags on file rm', () => {
    const r = run(['file', 'rm', '--help'])
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/--yes/)
    expect(r.stdout).toMatch(/--dry-run/)
    expect(r.stdout).toMatch(/--forever/)
  })
})
