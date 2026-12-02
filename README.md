# ugreen-nas-cli

Independent open-source **UGREEN NAS SDK** and **CLI**, implementing the UGOS Pro **OpenCLI** protocol natively — **no official `unc` runtime dependency**.

| Package | Description |
|---------|-------------|
| [`@inupedia/ugreen-nas-sdk`](./packages/sdk) | Protocol, auth, connection management, NAS APIs |
| [`@inupedia/ugreen-nas-cli`](./packages/cli) | Command-line tool built on the SDK |

[中文文档](./README.zh-CN.md)

## Status

`0.2.2` is the published npm release. This tree also accepts official `unc` argv (`--format=json`, `ctl os identity`, `taskmgr overview`) for direct CLI use. ugreen-nas-mcp calls the SDK in-process; official `unc` is only an explicit fallback there. Source commits after the `0.2.2` tag are not a separate npm version yet.

Verified live on one DXP4800 running UGOS Pro 1.22.1.0022 over UGREENlink: OS identity, storage, task overview, apps, docker, shared file list, search stream, isolated home-dir write/delete, and unc differential smoke. That is not a claim that every UGREEN model or firmware is supported. MCP catalog parity: **88/88 mapped** (SDK+CLI). That count is a command mapping. The 88 gateway behavior cases live in `ugreen-nas-mcp` and are run with `node scripts/mcp-behavior.mjs`. Performance and compatibility reports from this revision include the git commit, not only the package version. See [coverage matrix](./docs/reports/coverage-matrix.md) and [roadmap](./docs/roadmap.md).

## Quick start

```bash
pnpm install
pnpm build

# Credentials via environment (preferred)
export UGREEN_NAS_UGLINK_ID=your-id
export UGREEN_NAS_TOKEN=ugpoa_v1....

pnpm cli -- ping --json
pnpm cli -- doctor --json
pnpm cli -- ctl os-identity --json
pnpm cli -- storage volumes --json
```

Copy `.env.example` to `.env` for local development. `.env` is gitignored.

## SDK usage

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

const client = new UgreenNasClient({
  endpoint: process.env.UGREEN_NAS_UGLINK_ID!,
  token: process.env.UGREEN_NAS_TOKEN!,
  tls: { mode: 'strict' }, // default
})

const { identity } = await client.ping()
const volumes = await client.storage.volumes()
```

## TLS

| Mode | Use |
|------|-----|
| `strict` (default) | Verify certificates (UGREENlink / proper TLS) |
| `tofu` | Pin the certificate inside the TLS handshake, before the token is sent |
| `insecure` | Explicit opt-in only — never used for “compatibility” |

Plaintext `http://` does not carry a token unless `allowInsecureHttp` is set. Redirects cannot downgrade HTTPS to HTTP, and a cross-host redirect drops `Authorization`.

`--device <id>` uses only that profile. If `UGREEN_NAS_URL` or `UGREEN_NAS_UGLINK_ID` names a different NAS, the CLI exits with `device_mismatch` instead of switching devices. R2/R3 commands (`file rm`, overwrite, move, container stop, uninstall) need `--yes`. `--dry-run` is a server preview only when the RPC has `is_dry_run`; otherwise it is a local plan.

## Design principles

- SDK is the core; CLI depends on SDK (never the reverse)
- Official `unc` is a **dev-time differential baseline only**, not a runtime dependency
- MIT license; GPL code is not imported
- Tokens are never logged; use `redactSecrets` / JSON redaction in CLI

## Acknowledgments

OpenCLI transport/codec concepts and the protobuf catalog are adapted from [BuvkB/dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas) (MIT). See `packages/sdk/NOTICE-dsh-ugreen-nas.txt`.

## License

MIT
