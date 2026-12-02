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

client.on('request:start', (event) => console.log(event.queueMs))
client.on('request:complete', (event) => console.log(event.durationMs, event.dnsMs, event.tlsMs))
client.on('request:retry', (event) => console.log(event.delayMs))
client.on('relay:refresh', (event) => console.log(event.previousHost, event.nextHost))
client.on('transport:error', (event) => console.log(event.code))
```

Nothing is written unless you attach a listener. Events contain timing, byte counts, error codes, the relay host, and a resolved address. They do not contain the access token, headers, or request bodies.

`retry: 0` disables automatic retries, including the extra UGREENlink attempt. Deletes, uploads, and other calls that are not in the reviewed read list are never retried. Idempotent retries wait with exponential backoff and jitter. On a UGREENlink connection, two consecutive `network` or `timeout` errors halve the in-flight limit, down to 1. Four later successes raise it by one toward `maxConcurrent`. The per-request timeout is unchanged.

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

`downloadStream` asks `ReadFile` for protobuf `bytes` and keeps that buffer. It does not encode the chunk as base64 and decode it again. `filemgr.Filemgr/DownloadFile` is also a protobuf `bytes` field (`chunk`), not an HTTP octet-stream. Pass `chunkBytes` to `downloadTo` or `uploadFrom` to change the read size. The default download page is 1 MiB and the default upload read is 64 KiB. Compare `idleRssMiB` with `addedRssMiB` in the benchmark before treating Node.js RSS as transfer overhead.

Run the isolated live transfer against a test device with `UGREEN_LARGE_BYTES=1073741824 pnpm test:integration live-large-file`. It checks bytes transferred, SHA-256, sampled memory, and cleanup of the generated test directory. Use the repository's ignored `.env` or exported NAS settings to select the device.
