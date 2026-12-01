# Remaining issues / known gaps

Honest leftovers after MCP catalog parity reached **88/88** (SDK+CLI mapping).

| Item | Status | Notes / next verification |
|------|--------|---------------------------|
| Official npm publish | Intentionally blocked | Release workflow is gated; do not publish without explicit approval |
| Windows / Linux live NAS | Not run here | Code is Node ≥20 cross-platform; CI unit/build on Ubuntu; live tests run on macOS + UGREENlink |
| Destructive mutations live | Skipped by policy | docker/app start-stop/install not exercised against production containers |
| `DownloadFile` large streaming download | Not separate API | Bounded `file.read` / `readBytes` cover common cases; add streaming download if unc parity needed for huge files |
| Multipart upload resume | Unsupported by server | OpenCLI upload is full-file; matches unc (no resume) |
| Catalog regen automation | Manual | Documented in `docs/protocol-updates.md`; extractor scripts not vendored yet |
| Interactive CLI wizard | Minimal | `auth login --save` + env credentials; no full TTY wizard |
| Concurrent multi-device stress | Basic | Per-process client + keep-alive agents; no global scheduler yet |

None of the above block independent OpenCLI operation without official `unc`.
