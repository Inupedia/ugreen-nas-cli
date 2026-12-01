import type { Command } from 'commander'

/** Attach shared flags to a leaf command. */
export function withCommonOptions(command: Command): Command {
  return command.option('-j, --json', 'JSON output', false)
}

export function isJson(command: Command, program: Command): boolean {
  const local = command.opts().json
  const global = program.opts().json
  return Boolean(local || global || process.argv.includes('--json') || process.argv.includes('-j'))
}

export function deviceId(program: Command): string | undefined {
  return program.opts().device as string | undefined
}
