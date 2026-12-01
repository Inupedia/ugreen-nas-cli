# Changelog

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
