# UGREEN NAS CLI

Manage a UGREEN UGOS Pro NAS from the terminal or from a Node.js service. This independent project implements OpenCLI natively and publishes the **`ugreen-nas` command** and an **embeddable TypeScript SDK**. Both connect directly to the NAS without installing UGREEN's official `unc` CLI.

[Quick start](#quick-start) · [SDK vs. official unc](#why-use-the-sdk) · [SDK API](docs/api.md) · [简体中文](README.md)

| npm package | Use it for |
| --- | --- |
| [`@inupedia/ugreen-nas-cli`](https://www.npmjs.com/package/@inupedia/ugreen-nas-cli) | Device, storage, file, Docker, and app commands in a terminal or script |
| [`@inupedia/ugreen-nas-sdk`](https://www.npmjs.com/package/@inupedia/ugreen-nas-sdk) | Reusing connections and typed NAS APIs in an MCP gateway, Node.js service, or automation process |

## Why use the SDK

A long-running Node.js service can reuse a single `UgreenNasClient` and decode Protobuf directly. Each NAS query then avoids starting a CLI process and parsing its JSON output. The SDK also provides generated request and response types, a shared concurrency limit, file streaming, and UGREENlink relay refresh. The standalone CLI suits terminal workflows. Existing scripts that depend on official command behavior can continue to use `unc`.

### Measurements on the same NAS

DXP4800 running UGOS Pro 1.22.1.0022, accessed over UGREENlink from macOS arm64. This compares **in-process SDK 0.2.2** with **official `unc` 0.1.61, one process per request**. The official timings include process startup. In-process SDK timings do not apply to the standalone `ugreen-nas` executable.

| Measurement | In-process SDK | Official `unc` |
| --- | ---: | ---: |
| One warm identity request | **about 74 ms** | about 292 ms |
| 100 sequential identity requests | **7.64 s**, 100/100 succeeded | 29.09 s, 100/100 succeeded |
| Sequential request p95 | **about 88 ms** | about 315 ms |
| 256 MiB upload throughput / peak RSS | 5.10 MiB/s / 131 MiB | **5.57 MiB/s / 21 MiB** |
| 256 MiB download throughput / peak RSS | 7.24 MiB/s / 161 MiB | **8.10 MiB/s / 27 MiB** |
| Two minutes of low-rate reads | 112/112 succeeded | 93/93 succeeded |

The SDK took about one quarter of the official CLI's time in the sequential test. `unc` had higher file throughput and lower peak process memory in this sample. Both transfers passed byte-count and SHA-256 checks. Both concurrency-four runs had errors and neither backend received a successful response in the repeat, so concurrent throughput cannot be ranked reliably. The stability probe lasted two minutes. Other networks, models, and firmware require separate verification. [Method and results](docs/reports/p1-validation.md)

### Standalone CLI comparison

A read-only rerun built the SDK and this repository’s `ugreen-nas` from commit `8c7c3a2` and used the same model, firmware, and UGREENlink route. All three completed 20 sequential identity queries. SDK / `ugreen-nas` / official `unc` p50 was **76 / 364 / 289 ms** and p95 was **82 / 390 / 313 ms**. Both CLIs start a process per call. In the same run, the directory probe succeeded 3/3 through each project entry point and 0/3 through official `unc file ls-root`. The script flagged that failed probe. [Rerun command and conditions](README.md#同场加测本项目-cli)

## Quick start

Use Node.js 20 or later.

```bash
npm install -g @inupedia/ugreen-nas-cli

export UGREEN_NAS_UGLINK_ID='your-ugreenlink-id'
export UGREEN_NAS_TOKEN='your-access-token'

ugreen-nas ping --json
ugreen-nas doctor --json
ugreen-nas storage volumes --json
```

For a LAN or custom HTTPS endpoint, use `UGREEN_NAS_URL`, for example `https://192.168.1.10:9443`. Create a token under **Profile → Local Account → Access and Authorization → Access Token** and configure it locally. [UGREEN access token guide](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

The current source accepts selected official CLI forms such as `--format=json`, `ctl os identity`, and `taskmgr overview`. To try changes after the release tag, run from the repository:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm cli -- doctor --json
```

See [`.env.example`](.env.example) for local development.

## Embed the SDK in Node.js

```bash
npm install @inupedia/ugreen-nas-sdk
```

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

const client = new UgreenNasClient({
  endpoint: process.env.UGREEN_NAS_URL ?? process.env.UGREEN_NAS_UGLINK_ID!,
  token: process.env.UGREEN_NAS_TOKEN!,
})

try {
  console.log(await client.ctl.osIdentity())
  console.log(await client.storage.volumes())
} finally {
  client.close()
}
```

A long-running service can reuse a client per device and call `close()` at shutdown. [SDK API](docs/api.md) · [MCP integration contract](docs/migration/ugreen-nas-mcp.md)

## Connection security and compatibility

- **TLS** verifies certificates by default. For a self-signed LAN certificate, `tofu` pins the certificate before sending the token. Disabling verification requires selecting `insecure`.
- **Device and write protections** return `device_mismatch` when environment settings point away from a device selected with `--device`. High-risk CLI operations require `--yes`. A dry run reaches the server only when the procedure supports it.
- **MCP** [UGREEN NAS MCP](https://github.com/Inupedia/ugreen-nas-mcp) uses this SDK in process. Its 88 catalog mappings and gateway fixtures cover the integration contract. Live NAS coverage depends on the device, firmware, and token permissions. [Coverage matrix](docs/reports/coverage-matrix.md) · [Validation report](docs/reports/p1-validation.md)

[MIT License](LICENSE). The OpenCLI codec concepts and Protobuf catalog draw on [BuvkB/dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas). [SDK notice](packages/sdk/NOTICE-dsh-ugreen-nas.txt)


### Manage saved devices

Use `ugreen-nas auth login --endpoint <address> --id <id> --save-token` to verify and save a profile. Use `auth list` to inspect profiles, `auth use <id>` to select the default, and `auth forget <id>` to remove the local profile and its saved token. An environment endpoint plus token takes priority over the default. If only the token is supplied in the environment, bind it to a profile with `UGREEN_NAS_DEVICE`.
