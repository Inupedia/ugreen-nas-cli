import { redactSecrets, redactValue } from '@inupedia/ugreen-nas-sdk'

export function printJson(data: unknown, jsonFlag: boolean): void {
  const safe = redactValue(data)
  if (jsonFlag) {
    process.stdout.write(JSON.stringify(safe, null, 2) + '\n')
    return
  }
  process.stdout.write(JSON.stringify(safe, null, 2) + '\n')
}

export function printError(error: unknown, jsonFlag: boolean): never {
  const err = error as { message?: string; code?: string; status?: number; requestId?: string }
  const payload = redactValue({
    success: false,
    error: {
      message: redactSecrets(err?.message || String(error)),
      code: err?.code,
      status: err?.status,
      requestId: err?.requestId,
    },
  }) as {
    success: false
    error: { message: string; code?: string; status?: number; requestId?: string }
  }
  if (jsonFlag) {
    process.stderr.write(JSON.stringify(payload) + '\n')
  } else {
    process.stderr.write(`Error: ${payload.error.message}${payload.error.code ? ` [${payload.error.code}]` : ''}\n`)
  }
  process.exit(1)
}
