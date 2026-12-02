const BOOLEAN_FLAGS = new Set([
  'yes',
  'force',
  'offline',
  'check',
  'exclusive',
  'shield-recycle',
  'skip-hard-links',
  'installed',
  'update-available',
  'no-start',
  'dry-run',
  'id',
  'R',
])

export type ParsedArgv = {
  positionals: string[]
  flags: Map<string, string | true>
  timeoutSec: number
  yes: boolean
  dryRun: boolean
}

/** Parse the argv shape official unc and ugreen-nas-mcp already send. */
export function parseUncArgv(argv: string[]): ParsedArgv {
  const positionals: string[] = []
  const flags = new Map<string, string | true>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (arg === '-R') {
      flags.set('R', true)
      continue
    }
    if (arg === '-y') {
      flags.set('yes', true)
      continue
    }
    if (arg === '-d') {
      flags.set('d', argv[++i] ?? '1')
      continue
    }
    if (arg === '-f') {
      flags.set('format', argv[++i] ?? 'json')
      continue
    }
    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }
    const body = arg.slice(2)
    const eq = body.indexOf('=')
    if (eq >= 0) {
      flags.set(body.slice(0, eq), body.slice(eq + 1))
      continue
    }
    if (BOOLEAN_FLAGS.has(body) || argv[i + 1] === undefined || argv[i + 1]!.startsWith('-')) {
      flags.set(body, true)
      continue
    }
    flags.set(body, argv[++i] ?? true)
  }
  const timeout = Number(flags.get('timeout') ?? 30)
  return {
    positionals,
    flags,
    timeoutSec: Number.isFinite(timeout) && timeout > 0 ? timeout : 30,
    yes: flags.get('yes') === true,
    dryRun: flags.get('dry-run') === true,
  }
}

export function flag(parsed: ParsedArgv, name: string): string | undefined {
  const value = parsed.flags.get(name)
  return typeof value === 'string' ? value : undefined
}

export function numberFlag(parsed: ParsedArgv, name: string): number | undefined {
  const value = flag(parsed, name)
  if (value === undefined) return undefined
  const parsedNumber = Number(value)
  return Number.isFinite(parsedNumber) ? parsedNumber : undefined
}

/**
 * Official unc commands use spaces (`ctl os identity`) and `--format`.
 * The native commander surface keeps hyphenated names and `--json`.
 */
export function isUncCompatArgv(argv: string[]): boolean {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) return false
  if (argv[0] === 'version' || argv[0] === 'taskmgr') return true
  if (argv.some((arg) => arg === '--format' || arg.startsWith('--format='))) return true
  if (argv[0] === 'auth' && (argv[1] === 'logout' || argv.includes('--uglink-id') || argv.includes('--force') || argv.includes('--check'))) {
    return true
  }
  if (argv[0] === 'doctor' && argv.includes('--offline')) return true
  const head = argv.filter((arg) => !arg.startsWith('-')).slice(0, 4).join(' ')
  return [
    'ctl os',
    'ctl user',
    'ctl group',
    'ctl hardware',
    'storage disk',
    'storage pool',
    'storage volume',
    'file quota',
    'file tag',
    'docker compose',
    'search rm',
  ].some((prefix) => head === prefix || head.startsWith(prefix + ' '))
}
