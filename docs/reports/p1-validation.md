# SDK and MCP integration validation

## SDK versus official unc

Build the SDK and run the benchmark against a NAS configured by an ignored environment file. The default exercises device identity with one measured request, 100 sequential requests and another 100 at concurrency four. Each arm also runs a read probe at most once per second for two minutes. Set `UGREEN_BENCH_STABILITY_SECONDS` for longer runs.

```sh
pnpm build
UGREEN_BENCH_FILE_BYTES=268435456 node --env-file=.env scripts/benchmark-unc.mjs
```

Set `UGREEN_UNC_PATH` if the official CLI is outside PATH. Both arms check device identity before timing. The SDK reuses one client for requests. `unc` launches one process per request, so its reported latency includes process startup. The single request is measured after that identity check. Each arm runs separately. Sequential and concurrent batches report successful requests per second, p50 and p95, failures, and wall time.

Set `UGREEN_BENCH_OUTPUT` to save a JSON snapshot after each phase. A request batch that reaches its time limit reports the number of requests it did not attempt. Use `--transfer-only` with `UGREEN_BENCH_FILE_BYTES` to repeat just the file phase.

The optional file comparison creates random data and uses one uniquely named fixture directory under the NAS account's personal storage. It runs verified uploads and downloads to separate paths, checks file size and SHA-256, then removes that directory. Upload timing includes the hash pass. Each transfer includes process startup. Downloads use SDK `downloadTo` and the official `unc file download` command. Peak RSS includes the SDK's Node process or the official CLI process. The unc process is sampled every 100 ms on systems with `ps`; Windows reports unc RSS as unavailable. The report includes timestamp, device model, firmware, host platform and tool versions.

### DXP4800, UGOS Pro 1.22.1.0022, UGREENlink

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

The current [live report](nas-compatibility-latest.json) covers one DXP4800 running UGOS Pro 1.22.1.0022 over UGREENlink. Its identity and all 33 listed probes succeeded. The cross-model and cross-firmware gate requires at least one additional authorized model and firmware combination.

## MCP gateway compatibility

The [MCP gateway tests](https://github.com/Inupedia/ugreen-nas-mcp/blob/877ce43/test/catalog-behavior.test.js) exercise all 88 tool names over the real MCP HTTP transport against a backend fixture. They cover request schemas, authorization, approval, one execution per approved request, response projection, and rejection paths. Its official `unc 0.1.61` verifier checked all 88 command mappings on macOS arm64 with an isolated config. This repository separately checks that all 88 SDK method mappings resolve to callable methods. The test suite provides the gateway baseline for a future SDK backend.
