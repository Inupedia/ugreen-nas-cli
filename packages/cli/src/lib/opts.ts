import type { Command } from 'commander'

/** Attach shared flags to a leaf command. */
export function withCommonOptions(command: Command): Command {
  return command.option('-j, --json', 'JSON output', false)
}

/** `--yes` confirms R2/R3. `--dry-run` previews; it is a server dry-run only when the RPC supports it. */
export function withMutationOptions(command: Command): Command {
  return command
    .option('--yes', 'Confirm this high-risk or destructive operation', false)
    .option('--dry-run', 'Preview. Server dry-run only when the RPC has is_dry_run; otherwise a local plan', false)
}

export function mutationFrom(opts: { yes?: boolean; dryRun?: boolean }): { confirm: boolean; dryRun: boolean } {
  return { confirm: Boolean(opts.yes), dryRun: Boolean(opts.dryRun) }
}

export function isJson(command: Command, program: Command): boolean {
  const local = command.opts().json
  const global = program.opts().json
  return Boolean(local || global || process.argv.includes('--json') || process.argv.includes('-j'))
}

export function deviceId(program: Command): string | undefined {
  return program.opts().device as string | undefined
}
