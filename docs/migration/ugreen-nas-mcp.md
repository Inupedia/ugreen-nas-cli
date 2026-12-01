# Migrating ugreen-nas-mcp to `@inupedia/ugreen-nas-sdk`

Keep the existing MCP tool names, arguments, response shapes, and permission checks. Select the SDK or official `unc` backend before dispatch. Start with verified read tools, compare redacted JSON, then migrate confirmed writes by operation. A backend error may occur after a write took effect. Return the error to the caller and keep backend selection fixed for that invocation.

## SDK contract for v0.2.x

- Use `UgreenNasClient`, its domain methods, and generated protobuf return types. Use `client.rpc.call` for typed catalog RPCs, `client.rpc.callRaw` for runtime names, and `iterateStream` when the caller consumes individual frames. Limit tools to the existing gateway catalog.
- Require the existing MCP authorization and confirmation for each operation. SDK methods with R2/R3 confirmation require `confirm: true`. Show a server dry-run only when the SDK result is marked `dryRun: 'server'`. A `local_plan` describes the intended change without sending it.
- The SDK shares a concurrency limit across HTTP, uploads, and WebSockets. Transport failures can refresh a UGREENlink endpoint. The SDK retries reviewed unary reads and leaves mutation and stream replay to the caller's explicit operation policy. Keep the low-level `idempotent` override clear for writes and unknown RPCs.
- `downloadTo` commits a complete temporary file. The default publish step requires same-directory hard-link support. A destination collision yields `local_exists`; failed exclusive publication yields `local_commit_failed`. An abort before publishing yields `aborted`. A failed overwrite recovery yields `local_restore_failed` with `backupPath` for local recovery. Redact local paths in external tool errors as appropriate.
- `capabilities()` probes selected reads. Cache by client/session and refresh after permission changes or credential rotation. Keep write authorization under the MCP policy.

## Client lifecycle

Scope the cache key to the authenticated principal and device profile. For initial login, token rotation, and endpoint changes, construct a candidate and validate it with `ping()`. Keep the existing session if validation fails. After a successful replacement, close the previous client to abort its queued and active requests. Invalidate capability results independently when permissions change. Logout and shutdown also close candidates that are still being validated.

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

type Credentials = { endpoint: string; token: string }

export function createSdkBackend() {
  const active = new Map<string, UgreenNasClient>()
  const pending = new Map<string, UgreenNasClient>()
  let closed = false

  function logout(sessionKey: string) {
    pending.get(sessionKey)?.close()
    pending.delete(sessionKey)
    active.get(sessionKey)?.close()
    active.delete(sessionKey)
  }

  return {
    async login(sessionKey: string, credentials: Credentials) {
      if (closed) throw new Error('SDK backend is closed')
      const candidate = new UgreenNasClient({ ...credentials, tls: { mode: 'strict' } })
      pending.get(sessionKey)?.close()
      pending.set(sessionKey, candidate)
      try {
        await candidate.ping()
        if (pending.get(sessionKey) !== candidate) throw new Error('Login was superseded')
        const previous = active.get(sessionKey)
        active.set(sessionKey, candidate)
        previous?.close()
      } finally {
        if (pending.get(sessionKey) === candidate) pending.delete(sessionKey)
        if (active.get(sessionKey) !== candidate) candidate.close()
      }
    },
    clientFor(sessionKey: string) {
      const client = active.get(sessionKey)
      if (!client) throw new Error('NAS session is unavailable')
      return client
    },
    logout,
    close() {
      closed = true
      for (const key of new Set([...active.keys(), ...pending.keys()])) logout(key)
    },
  }
}
```

## Operation policy

| Field | Source for integration |
|---|---|
| `riskLevel` | Gateway authorization for the exact operation and arguments, including modes such as recycle versus permanent delete |
| `idempotent` | SDK's reviewed unary-read allowlist. Verify any additional operation against actual device behavior before opting in |
| `supportsDryRun` | SDK operation behavior and returned dry-run marker |
| `streaming` | Catalog method flags and SDK transfer entry points |
| `requiredCapability` | Gateway tool requirements and the read-only SDK capability snapshot |

Use the parity matrix for migration sequencing. Verify the SDK path on supported NAS firmware before opting an existing tool into the SDK backend. Keep `unc` available as an explicitly selected compatibility backend during the rollout.
