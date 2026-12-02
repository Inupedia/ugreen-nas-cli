# Changelog

## 0.2.3

- CLI device profiles can be listed, selected, and removed. Rotated credentials are scoped to the selected endpoint, and config files are atomically replaced with private permissions.
- Environment tokens require an endpoint or profile binding. SDK endpoint URLs reject embedded user credentials.
- npm ships the current CLI compatibility surface and SDK cancellation support used by MCP.


## Unreleased

### SDK
- Idempotent retries wait with exponential backoff and jitter. `retry: 0` disables retries, including the extra UGREENlink attempt. Calls that are not reviewed reads are still not retried
- A UGREENlink client halves its in-flight limit after two consecutive `network` or `timeout` errors and steps it back after successes. The request timeout is unchanged
- Optional `request:start`, `request:complete`, `request:retry`, `relay:refresh`, and `transport:error` events report timing and error class without tokens or request bodies
- File downloads decode protobuf bytes in place. `downloadTo` and `uploadFrom` accept `chunkBytes`
- `withRpcSignal(signal, run)` binds an AbortSignal to domain calls that do not take a signal argument, so an MCP cancellation aborts the OpenCLI request
- DNS timing keeps Node's `lookup` `all` option. Forcing a single address made HTTPS report `Invalid IP address: undefined`

### Tests
- The benchmark passes its concurrency into the client, alternates SDK, this CLI, and official unc, and records failure rate, timeout rate, relay changes, and idle-versus-added memory
- NAS compatibility probes check storage, file list, Docker, CPU, memory, and interface shape. An empty object is not treated as support
- `node scripts/mcp-behavior.mjs` runs the 88 gateway behavior tests from `ugreen-nas-mcp` instead of copying them

## 0.2.2 — 2026-12-01

### SDK
- Downloads write to an exclusive temporary file and check cancellation before publishing. A hard link enforces no-overwrite commits, including concurrent writers
- Failed overwrite recovery reports the retained backup path
- HTTP responses reject on error, abort, or an early close, and refuse a body larger than 32 MiB
- A UGREENlink relay is resolved again after a network or timeout failure. Only an idempotent read is retried
- `client.rpc.call` is strictly typed. Dynamic names use `client.rpc.callRaw`. Domain methods return the generated message types

### Release
- The release workflow runs the Node 20/22 matrix on Linux, macOS, and Windows before publishing with npm Trusted Publishing, then verifies an anonymous installation of both exact versions

## 0.2.1 — 2026-12-01

### SDK
- Catalog generation now emits message field types and an `RpcTree`. `client.rpc.call` infers the request and response for a known method
- `downloadTo` writes `path.partial`, replaces the destination only after the last byte, and refuses to overwrite a local file unless `overwrite` is set. A failed download deletes the partial file unless `keepPartial` is set
- Download reads pass `AbortSignal` into the HTTP request. Upload uses `pipeline`, so a stream error destroys the request
- Multipart filenames escape quotes and newlines
- `uploadFrom` can be aborted while hashing and refuses to upload when the file's size, mtime, or inode changes between the hash and the body
- HTTP, multipart upload, and WebSocket streams share one concurrency limit. A queued request can be aborted, and `close()` aborts active calls and sockets
- `search.iterate` yields each WebSocket frame as it arrives

### Release
- The release workflow publishes with GitHub OIDC trusted publishing and does not send `NPM_TOKEN`
- Anonymous `npm view` is required before a run is treated as published
- `@inupedia/ugreen-nas-sdk@0.2.0` and `@inupedia/ugreen-nas-cli@0.2.0` are anonymously installable. `npm stage list` shows nothing waiting. 0.2.1 is not published; the next tag uses Trusted Publishing instead of the bypass-2FA token

## 0.2.0 — 2026-12-01

### Security
- Upload replace, rename, copy, quota changes, tag deletion, app install, and app update require `confirm` / `--yes`
- A saved token is bound to the device id and endpoint. Changing the address requires `auth login` again
- A damaged TLS pin file fails closed instead of trusting a new certificate
- Windows tells the user that the token falls back to a mode-0600 config file

### SDK
- `client.rpc.call(service, method, request)` is indexed from the protobuf catalog (533 methods). It is not exposed as CLI or MCP tools
- `file.uploadFrom`, `file.uploadStream`, `file.downloadStream`, and `file.downloadTo` move file bytes without buffering the whole file first
- `readBytes` throws `payload_too_large` when the file continues past the limit
- `client.close()`, `client.status()`, per-client concurrency, `AbortSignal`, and retry only for calls marked `idempotent`
- `client.capabilities()` probes read-only calls and leaves write and delete as `unknown`

### Release
- npm publish runs only for a version tag after tests pass, and a manual dry-run cannot publish
- Release workflow uses one `npm-release` concurrency group

## 0.1.1 — 2026-12-01

### Security
- TOFU pins the peer certificate inside `createConnection`, before the socket is given to HTTP and before any token is written
- Bearer tokens are refused on plaintext HTTP unless `allowInsecureHttp` is set
- HTTPS to HTTP redirects are rejected; cross-origin redirects drop `Authorization`
- UGREENlink relays must be `*.ug.link` and must not resolve to loopback, link-local, or private addresses
- `--device` is bound to that profile. A different env endpoint is `device_mismatch` and is not used
- R2/R3 SDK methods require `confirm: true`. CLI uses `--yes`. `--dry-run` is a server preview only when the RPC has `is_dry_run`
- Login accepts a hidden prompt, `--token-stdin`, `UGREEN_NAS_TOKEN`, or the OS keychain. CLI errors are redacted
- CLI version and User-Agent come from package.json

### CI
- Unit tests run on Linux, macOS, and Windows for Node 20 and 22. pnpm comes from `packageManager`
- Tag pushes publish the SDK, then the CLI, with a pack-install check. An already-published version can be retried

## 0.1.0 — 2026-12-01

### Added
- `@inupedia/ugreen-nas-sdk`: OpenCLI unary + WebSocket streaming, UGREENlink, catalog protobuf codec, TLS strict/tofu
- Domain APIs: file, storage, task, app, docker, download, ctl, search
- `@inupedia/ugreen-nas-cli`: auth, doctor/ping, ctl, file, search, storage, task, docker, app, download, network
- Unit, mock OpenCLI, MCP parity contract, CLI help, live integration, unc differential harness
- Docs: EN/ZH README, coverage matrix, MCP parity, migration guide, protocol update notes, CI/release workflows

### Security
- `.env` gitignored; redaction helpers; TLS verification on by default; no unc runtime dependency
