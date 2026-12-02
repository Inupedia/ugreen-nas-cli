# SDK and MCP integration validation

Checked-in live samples below were produced at commit `74a17c5`. Later benchmark and compatibility JSON files include `commit` as well as `sdk`.

## SDK versus official unc

Build the SDK and run the benchmark against a NAS configured by an ignored environment file. The comparison uses one request deadline (`UGREEN_BENCH_TIMEOUT_MS`, default 10 seconds) and disables SDK retries (`retry: 0`), matching official unc, which does not retry. The SDK client is constructed with `maxConcurrent` equal to the test concurrency.

The report has three surfaces: `sdk` is the in-process client and reuses its connection; `cli` is this repository's CLI and starts a process per request; `unc` is the official CLI and also starts a process per request. A cold request uses a new SDK client. Warmed rounds then alternate which surface runs first. `UGREEN_BENCH_ROUNDS` defaults to 2.

```sh
pnpm build
UGREEN_BENCH_SWEEP=1,2,4,8,16 UGREEN_BENCH_SWEEP_COUNT=8 \
  UGREEN_BENCH_FILE_SET=268435456,1073741824,4294967296 \
  UGREEN_BENCH_CHUNK_BYTES=65536 \
  node --env-file=.env scripts/benchmark-unc.mjs
```

Run that once against a LAN URL and once against a UGREENlink id. `sweep` is the concurrency ladder. `fullConnect` is recorded only for a relay: the SDK looks the id up again, while unc and this CLI keep the already resolved address. `diagnostics` lists relay host changes and the median DNS, TLS, and queue times. File rows include `idleRssMiB` and `addedRssMiB` for the SDK child. Node.js RSS is not expected to match the official process. The useful check is whether added memory grows with the file size. `UGREEN_BENCH_FILE_SET` accepts 256 MiB, 1 GiB, and 4 GiB sizes. Omit it to keep the single `UGREEN_BENCH_FILE_BYTES` transfer.

The default without those variables still runs identity, directory, Docker, storage, and CPU samples, then the optional file size. Set `UGREEN_BENCH_STABILITY_SECONDS=0` to skip the timed probe.

Set `UGREEN_UNC_PATH` if the official CLI is outside PATH. SDK and unc must report the same model and firmware before timing starts. `unc` and this CLI include process startup in their latency. The SDK sample does not. Batches report successes, failure rate, timeout rate, p50, p95, and wall time. Set `UGREEN_BENCH_OUTPUT` to save JSON after each phase. Use `--transfer-only` with `UGREEN_BENCH_FILE_BYTES` to repeat just the file phase.

The optional file comparison creates random data and uses one uniquely named fixture directory under the NAS account's personal storage. It runs verified uploads and downloads to separate paths, checks file size and SHA-256, then removes that directory. Upload timing includes the hash pass. Each transfer includes process startup. Downloads use SDK `downloadTo` and the official `unc file download` command. Peak RSS includes the SDK's Node process or the official CLI process. The unc process is sampled every 100 ms on systems with `ps`; Windows reports unc RSS as unavailable. The report includes timestamp, device model, firmware, host platform and tool versions.

### DXP4800, UGOS Pro 1.22.1.0022, UGREENlink, commit 74a17c5

These numbers are the previous harness. They are not a rerun of the fairness and memory changes above.

| Measurement | SDK 0.2.2 | Official unc 0.1.61 |
| --- | ---: | ---: |
| Single warm identity request | 74.11 ms | 292.07 ms |
| 100 sequential identity requests | 7.636 s, 100/100 | 29.086 s, 100/100 |
| 100 identity requests at concurrency four | 0.32 successful req/s, 76/100 | 1.00 successful req/s, 71/100 |
| 256 MiB upload throughput / peak RSS | 5.10 MiB/s / 130.77 MiB | 5.57 MiB/s / 21.14 MiB |
| 256 MiB download throughput / peak RSS | 7.24 MiB/s / 160.56 MiB | 8.10 MiB/s / 26.63 MiB |
| Two-minute stability sample | 112/112 | 93/93 |

Both transfers matched the source byte count and SHA-256. The concurrent phase was affected by a UGREENlink interruption. The SDK recorded 24 network errors, and unc recorded 29 exits with code 1. These samples describe the observed run. The two-minute stability sample is a short probe and does not establish long-duration availability.

In the request-only repeat, the SDK completed 100/100 sequential requests and unc completed 97/100. At concurrency four neither arm got a successful response. The SDK timed out 36 requests at its client deadline and left 64 unattempted. unc exited with code 1 for 80 requests and left 20 unattempted. Two interrupted runs are insufficient for a reliable throughput ranking at concurrency four on this route.

See [the first run](unc-benchmark-latest.json) and [the request-only repeat](unc-benchmark-concurrency-repeat.json).

## NAS model and firmware coverage

Each environment file selects a device with `UGREEN_NAS_TOKEN` and either `UGREEN_NAS_UGLINK_ID` or `UGREEN_NAS_URL`. Keep those files outside the repository or use an ignored path. The runner performs authenticated read probes, records only capability status and error codes, and closes each client. A device's returned model and firmware determine coverage. Missing coverage and unknown results fail the run. Permission denials and unsupported features are reported separately.

```sh
UGREEN_MATRIX_MIN_MODELS=2 UGREEN_MATRIX_MIN_FIRMWARES=2 \
  node scripts/verify-nas-matrix.mjs /path/to/nas-a.env /path/to/nas-b.env
```

The current [live report](nas-compatibility-latest.json) was produced at commit `74a17c5` and covers one DXP4800 running UGOS Pro 1.22.1.0022 over UGREENlink. Its identity and all 33 listed probes succeeded under the old "any object counts" check. The runner now requires storage capacity, file-list fields, container id/name/status, CPU and memory ranges, and a network interface with an address. An empty object is `unknown`. Token role is recorded as `unknown` because the identity API does not return it. The cross-model and cross-firmware gate still requires at least one additional authorized model and firmware combination. This is not a statement of compatibility with every UGREEN NAS.

## MCP gateway compatibility

The [MCP gateway tests](https://github.com/Inupedia/ugreen-nas-mcp/blob/877ce43/test/catalog-behavior.test.js) are the only copy of the 88 behavior cases. `node scripts/mcp-behavior.mjs` runs that file. It drives the real MCP HTTP transport and injects one `run()` backend, so the same assertions cover schema, authorization, approval, and a single execution. Point `UGREEN_MCP_DIR` at the MCP checkout. A live official-unc backend and a live SDK backend should be two implementations of that `run()` function in the MCP repo, not a second suite here. This repository still checks that all 88 SDK method mappings resolve to functions. That check does not execute them against a NAS.
