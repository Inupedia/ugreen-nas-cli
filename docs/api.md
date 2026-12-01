# SDK API reference (`@inupedia/ugreen-nas-sdk`)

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

## Not yet implemented

