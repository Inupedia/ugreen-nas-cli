# Migrating ugreen-nas-mcp from official `unc` to `@inupedia/ugreen-nas-sdk`

## Goal

Replace `createUnc()` spawn layer in [ugreen-nas-mcp](https://github.com/Inupedia/ugreen-nas-mcp) while keeping `src/catalog.js` / MCP tool surface unchanged.

## Integration contract

Keep the existing MCP tool names, arguments, and permission checks. The SDK is the transport behind those tools. Do not register one MCP tool per catalog RPC.

- One `UgreenNasClient` per device. Call `close()` on logout. The client refreshes a UGREENlink relay after a network failure and retries only calls marked `idempotent`
- Use domain methods (`file`, `storage`, `ctl`, `docker`, and the others). Their return values are the generated protobuf message types
- `client.rpc.call(service, method, request)` is for a known catalog method and checks the request type. `client.rpc.callRaw` accepts dynamic names. Neither is an MCP tool by itself
- R2 and R3 methods still require `confirm: true`. A write is not retried after a dropped connection
- `capabilities()` may hide read tools that the device denied. Leave write and delete tools gated by the existing MCP permission policy, not by probing them
- File downloads do not replace a local path unless `overwrite` is set. Uploads that replace a remote file require confirmation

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
        return { authenticated: true, ...c.status() }
      } catch {
        return { authenticated: false }
      }
    },
    async logout(deviceId: string) {
      clients.get(deviceId)?.close()
      clients.delete(deviceId)
    },
  }
}
```

## Migration phases

1. Move the read-only MCP tools onto the domain APIs and compare redacted JSON with `unc`
2. Move confirmed write tools one group at a time. Keep `unc` available behind the existing backend switch until each group matches
3. Keep the current tool schemas and security policy while the backend changes

## Do not

- Register all 533 catalog methods as MCP tools
- Modify the MCP repository from this project without explicit approval
- Retry a delete, move, upload, or other mutation after a relay change
