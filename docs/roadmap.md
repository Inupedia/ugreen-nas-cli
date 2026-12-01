# Roadmap

Positioning: SDK first, CLI second, MCP ready. This is a plan, not a claim that later items already exist.

## 0.1.1 (landed)

- Certificate pin is checked before the token is sent
- Explicit device selection cannot be replaced by another NAS in the environment
- R2/R3 operations require `confirm` / `--yes`. Dry-run is labeled server or local plan
- CI covers three operating systems. A tag publishes the SDK, then the CLI

## 0.2.0 (not implemented)

- Generate typed APIs from the protobuf catalog. Keep `client.file.list()` and add `client.rpc.call()`. Do not expose every RPC as a CLI or MCP tool
- Real streaming: `uploadStream`, `downloadStream`, `downloadTo`, `uploadFrom`, `search.iterate`, with abort, progress, and backpressure. `readBytes` must not return a truncated file as if it were complete
- Connection lifecycle: `close()`, per-device concurrency, retry only for idempotent reads
- Separate mapping coverage from behavior tests. Add a local OpenCLI mock for auth, TLS, redirects, disconnects, and incomplete uploads

## 0.3.0 (not implemented)

- `client.capabilities()` with supported, unsupported, denied, and unknown. Do not probe by running destructive calls
- An MCP adapter module outside the SDK core, so tools can be filtered by device capability

## Out of scope

Web UI, a graphical client, a plugin market, an LLM inside the SDK, unpublished UGOS APIs, cloning the official CLI syntax, and splitting into more than the SDK and CLI packages.
