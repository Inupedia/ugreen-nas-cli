const TOKEN_RE = /ugpoa_v1\.[a-zA-Z0-9]+\.[A-Za-z0-9+/=_-]+/g
const BEARER_RE = /Bearer\s+[A-Za-z0-9._+/=-]+/gi

/** Redact access tokens from strings before logging or reporting. */
export function redactSecrets(input: string): string {
  return input
    .replace(TOKEN_RE, 'ugpoa_v1.[REDACTED]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
}

export function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redactSecrets(value)
  if (Array.isArray(value)) return value.map(redactValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/token|password|secret|authorization|credential/i.test(k)) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = redactValue(v)
      }
    }
    return out
  }
  return value
}
