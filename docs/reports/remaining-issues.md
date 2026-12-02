# Remaining issues / known gaps

Honest leftovers after MCP catalog parity reached **88/88** (SDK+CLI mapping).

| Item | Status | Notes / next verification |
|------|--------|---------------------------|
| Official npm publish | Intentionally blocked | Release workflow is gated; do not publish without explicit approval |
| Windows / Linux live NAS | Not run here | Code is Node ≥20 cross-platform; CI unit/build on Ubuntu; live tests run on macOS + UGREENlink |
| Destructive mutations live | Skipped by policy | docker/app start-stop/install not exercised against production containers |
| Large file download | Paged `ReadFile` | `downloadTo` pages protobuf bytes. `DownloadFile.chunk` is the same kind of field, not an HTTP octet-stream |
| Multipart upload resume | Unsupported by server | OpenCLI upload is full-file; matches unc (no resume) |
| Catalog regen automation | Manual | Documented in `docs/protocol-updates.md`; extractor scripts not vendored yet |
| Interactive CLI wizard | Minimal | `auth login --save` + env credentials; no full TTY wizard |
| UGREENlink concurrency | Open | Two runs at commit `74a17c5` failed the second 4-wide burst for both this SDK and official unc. The client now backs off idempotent retries and lowers relay concurrency after consecutive transport errors. A LAN-versus-relay sweep at 1, 2, 4, 8, and 16 is still required |

None of the above block independent OpenCLI operation without official `unc`.
