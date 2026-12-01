# Migrating ugreen-nas-mcp from official `unc` to `@inupedia/ugreen-nas-sdk`

## Goal

Replace `createUnc()` spawn layer in [ugreen-nas-mcp](https://github.com/Inupedia/ugreen-nas-mcp) while keeping `src/catalog.js` / MCP tool surface unchanged.

## Suggested adapter

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

export function createSdkUnc() {
  const clients = new Map<string, UgreenNasClient>()

  function clientFor(deviceId: string, host: string, token: string) {
    let c = clients.get(deviceId)
    if (!c) {
      c = new UgreenNasClient({ endpoint: host, token, tls: { mode: 'strict' } })
      clients.set(deviceId, c)
    }
    return c
  }

  return {
    async login(deviceId: string, creds: { host: string; token: string }) {
      const c = clientFor(deviceId, creds.host, creds.token)
      await c.ping()
    },
    async status(deviceId: string) {
      const c = clients.get(deviceId)
      if (!c) return { authenticated: false }
      try {
        await c.ping()
        return { authenticated: true }
      } catch {
        return { authenticated: false }
      }
    },
    async logout(deviceId: string) {
      clients.delete(deviceId)
    },
    async run(tool: { command: string[] }, args: Record<string, unknown>) {
      // Map catalog command → SDK domain method (incremental).
      throw new Error(`SDK mapping not yet implemented for ${tool.command.join(' ')}`)
    },
  }
}
```

## Migration phases

1. Ship SDK with parity for all **default-enabled** MCP tools
2. Add command→SDK mapper covering `docs/tools.md` (88 tools)
3. Keep `scripts/verify-unc.js` as contract; add `verify-sdk` twin
4. Feature-flag MCP to use SDK; compare JSON shapes with redaction
5. Remove `unc` install path from MCP when parity is green

## Do not

- Publish npm packages until authorized
- Modify the MCP repository from this project without explicit approval
