import { OpenCLIError } from './errors.js'

/** R0 read, R1 ordinary write, R2 high-risk change, R3 destructive. */
export type RiskLevel = 'R0' | 'R1' | 'R2' | 'R3'

export type MutationOptions = {
  /** Caller explicitly accepts the side effect. CLI: `--yes`. */
  confirm?: boolean
  /**
   * Preview. When the RPC has `is_dry_run`, the SDK sends a server preview.
   * Otherwise the SDK returns a local plan and does not call the NAS.
   */
  dryRun?: boolean
}

export function requireConfirmation(
  level: 'R2' | 'R3',
  options: MutationOptions | undefined,
  operation: string,
): void {
  if (options?.dryRun) return
  if (options?.confirm === true) return
  throw new OpenCLIError(
    `${operation} is risk ${level} and was not confirmed. Pass confirm: true (CLI: --yes), or dryRun: true to preview.`,
    { code: 'confirmation_required' },
  )
}

export function asServerDryRun<T>(enabled: boolean | undefined, risk: RiskLevel, result: T) {
  if (!enabled) return result
  return { dryRun: 'server' as const, risk, result }
}

export function localPlan(operation: string, detail: Record<string, unknown>) {
  return {
    dryRun: 'local_plan' as const,
    operation,
    ...detail,
    note: 'This method has no server-side dry-run. No request was sent, and the plan is not a guarantee of the live result.',
  }
}
