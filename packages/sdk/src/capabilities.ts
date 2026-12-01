export type CapabilityState = 'supported' | 'unsupported' | 'denied' | 'unknown'

/** Classify a failed read probe. This does not run the call. */
export function classifyProbe(error: unknown): Exclude<CapabilityState, 'supported'> {
  const code = String((error as { code?: string })?.code || '')
  const message = String((error as { message?: string })?.message || '')
  if (/permission|unauthorized|forbidden|access not allowed|unauthenticated|1301|\b401\b|\b403\b/i.test(`${code} ${message}`)) {
    return 'denied'
  }
  if (/unimplemented|unknown method|not implemented|\b404\b/i.test(`${code} ${message}`)) return 'unsupported'
  return 'unknown'
}
