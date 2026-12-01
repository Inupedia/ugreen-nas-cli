# SDK API reference (`@inupedia/ugreen-nas-sdk`)

## v0.2.x compatibility

Integrations can rely on the package entry points, existing domain method signatures, generated RPC types, and the lifecycle methods `connect()`, `ping()`, `status()`, `capabilities()`, and `close()`. v0.2.x patch releases preserve this surface. MCP callers can follow the [integration contract](migration/ugreen-nas-mcp.md).

## Construct a client

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

const client = new UgreenNasClient({
  endpoint: process.env.UGREEN_NAS_UGLINK_ID!, // or LAN URL / IP
  token: process.env.UGREEN_NAS_TOKEN!,        // ugpoa_v1...
  tls: { mode: 'strict' },                    // strict | tofu | insecure
  timeoutMs: 30_000,
})

await client.ping()
```

## Domain modules

| Module | Examples |
|--------|----------|
| `client.ctl` | `osIdentity()`, `users()`, `groups()`, `networkGeneral()`, `interfaces()`, hardware `*Config()` |
| `client.storage` | `disks()`, `pools()`, `volumes()`, `smart()` |
| `client.task` | `overview()`, `cpu()`, `gpu()`, `memory()`, `network()`, `disk()`, `volume()`, `processes()`, `services()` |
| `client.file` | `list()`, `stat()`, `read()` / `readBytes()`, `writeOrCreate()`, `mkdir()`, `remove({ forever })`, checksums, `find()` (stream), tags, quota |
| `client.search` | `titleStream({ query, search_paths })` |
| `client.app` | `list()`, `search()`, `get()`, `status()`, `start()` / `stop()`, `*Stream()` install/update/uninstall |
| `client.docker` | containers/images/compose/search/portCheck/dirCheck/stats/gpuCheck + mutations |
| `client.download` | `list()`, `status()`, `create()`, `pause()` / `resume()` / `retry()` / `remove()` |

## Low-level OpenCLI

```ts
await client.call(socketId, service, method, request)
await client.callStream(socketId, service, method, request, timeoutMs)
```

Catalog: `loadCatalog()` — 1189 messages / 53 services.

## Errors

Throws `OpenCLIError` with `code`, optional `status`, `requestId`. Never log raw tokens; use `redactSecrets` / `redactValue`.

## File transfers

`downloadTo` uses an exclusive same-directory hard link by default. Use `overwrite: true` to explicitly allow replacement. Cancellation is checked immediately before the filesystem publish operation. That operation cannot be interrupted once submitted. A failed restore surfaces `local_restore_failed` with a local `backupPath` for recovery.

Run the isolated live transfer against a test device with `UGREEN_LARGE_BYTES=1073741824 pnpm test:integration live-large-file`. It checks bytes transferred, SHA-256, sampled memory, and cleanup of the generated test directory. Use the repository's ignored `.env` or exported NAS settings to select the device.
