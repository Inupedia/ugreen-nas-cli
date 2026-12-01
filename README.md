# ugreen-nas-cli

Independent open-source **UGREEN NAS SDK** and **CLI**, implementing the UGOS Pro **OpenCLI** protocol natively — **no official `unc` runtime dependency**.

| Package | Description |
|---------|-------------|
| [`@inupedia/ugreen-nas-sdk`](./packages/sdk) | Protocol, auth, connection management, NAS APIs |
| [`@inupedia/ugreen-nas-cli`](./packages/cli) | Command-line tool built on the SDK |

[中文文档](./README.zh-CN.md)

## Status

`0.1.0` — OpenCLI transport (unary + streaming), UGREENlink, TLS-strict by default, domain APIs, and CLI are usable on real NAS **without** official `unc`.

Verified live: OS identity, storage, task overview, apps, docker, shared file list, search stream, isolated home-dir write/delete, and unc differential smoke. MCP catalog parity: **88/88** fully mapped (SDK+CLI), **0** partial, **0** missing — see [coverage matrix](./docs/reports/coverage-matrix.md).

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
| `tofu` | Trust-on-first-use pin for LAN self-signed certs |
| `insecure` | Explicit opt-in only — never used for “compatibility” |

## Design principles

- SDK is the core; CLI depends on SDK (never the reverse)
- Official `unc` is a **dev-time differential baseline only**, not a runtime dependency
- MIT license; GPL code is not imported
- Tokens are never logged; use `redactSecrets` / JSON redaction in CLI

## Acknowledgments

OpenCLI transport/codec concepts and the protobuf catalog are adapted from [BuvkB/dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas) (MIT). See `packages/sdk/NOTICE-dsh-ugreen-nas.txt`.

## License

MIT
