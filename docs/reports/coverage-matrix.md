# Feature coverage matrix

Status legend:

| Status | Meaning |
|--------|---------|
| `implemented` | Code present in SDK/CLI |
| `unit_ok` | Unit / mock / contract tests passed |
| `live_ok` | Verified against real NAS |
| `denied` | Token/permission insufficient (same class as unc when noted) |
| `unc_diff_ok` | Aligned with official unc differential harness |

Credentials, tokens, and full hostnames are never recorded here.

## Transport & protocol

| Feature | Status |
|---------|--------|
| OpenCLI unary protobuf | implemented, unit_ok, live_ok |
| OpenCLI WebSocket stream | implemented, live_ok |
| Multipart UploadFile | implemented, live_ok |
| UGREENlink resolve | implemented, live_ok |
| Endpoint normalize | implemented, unit_ok |
| Bearer token auth | implemented, live_ok |
| TLS strict (default) | implemented, live_ok |
| TLS TOFU | implemented |
| Redirect auth strip | implemented |
| Keep-alive | implemented |
| Relay adaptive concurrency and retry backoff | implemented, unit_ok. Not re-measured on a NAS after commit 74a17c5 |
| Diagnostic events (`request:*`, `relay:refresh`, `transport:error`) | implemented, unit_ok. Off unless a listener is attached |

## MCP parity (88 tools)

| Status | Count |
|--------|------:|
| implemented (SDK+CLI) | 88 |
| partial | 0 |
| missing | 0 |

Source of truth for the mapping: `packages/sdk/src/catalog/mcp-parity.ts` plus contract tests. Gateway behavior stays in `ugreen-nas-mcp/test/catalog-behavior.test.js`.

Live rows below are one DXP4800, UGOS Pro 1.22.1.0022, over UGREENlink. They are not a multi-model matrix.

## Live evidence (2026-12-01)

| Area | Result |
|------|--------|
| ctl os identity / network / zram | live_ok; identity unc_diff_ok |
| storage disks/volumes | live_ok; volumes unc_diff_ok |
| task overview | live_ok; unc_diff_ok |
| app list/status/search | live_ok |
| docker containers / search / gpu / port | live_ok; containers unc_diff_ok |
| file shared-root list | live_ok |
| file direct `/volume1` | denied 1301 (matches unc) |
| search title stream | live_ok |
| isolated writeOrCreate | live_ok |
| multipart upload + readback | live_ok |
| Independent PATH without `unc` | live_ok |

## Independence gate

| Check | Result |
|-------|--------|
| No `unc` runtime dependency | **Yes** |
| Works with PATH excluding `unc` | **Yes** |
| TLS verification disabled for compatibility | **No** |

## Artifacts

- `docs/reports/live-smoke-latest.json`
- `docs/reports/unc-diff-latest.json`
- `docs/reports/mcp-parity-matrix.md`
- `docs/reports/catalog-version.md`
- `docs/reports/remaining-issues.md`
