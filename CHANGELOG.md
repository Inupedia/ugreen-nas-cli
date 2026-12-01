# Changelog

## 0.1.0 — 2026-12-01

### Added
- `@inupedia/ugreen-nas-sdk`: OpenCLI unary + WebSocket streaming, UGREENlink, catalog protobuf codec, TLS strict/tofu
- Domain APIs: file, storage, task, app, docker, download, ctl, search
- `@inupedia/ugreen-nas-cli`: auth, doctor/ping, ctl, file, search, storage, task, docker, app, download, network
- Unit, mock OpenCLI, MCP parity contract, CLI help, live integration, unc differential harness
- Docs: EN/ZH README, coverage matrix, MCP parity, migration guide, protocol update notes, CI/release workflows

### Security
- `.env` gitignored; redaction helpers; TLS verification on by default; no unc runtime dependency
