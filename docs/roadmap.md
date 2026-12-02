# Roadmap

Positioning: SDK first, CLI second, MCP ready. This is a plan. Items below say what is present in this repository and what is still missing.

## 0.1.1 (landed)

- Certificate pin is checked before the token is sent
- Explicit device selection cannot be replaced by another NAS in the environment
- R2/R3 operations require `confirm` / `--yes`. Dry-run is labeled server or local plan
- CI covers three operating systems. A tag publishes the SDK, then the CLI

## 0.2.2 (this release)

Landed:

- Exclusive no-overwrite download commits, a final cancellation check, and an explicit recovery error with the backup path
- HTTP response errors, early close, and a 32 MiB body limit
- UGREENlink relay refresh after network or timeout failures, with a retry only for idempotent reads
- `rpc.call` is strict. `rpc.callRaw` is the dynamic escape hatch. Domain methods return generated message types

Still open:

- Configure npm Trusted Publishing for both packages with the `Inupedia/ugreen-nas-cli` repository, `release.yml` workflow, and `npm-publish` environment. After a public publish, `node scripts/verify-pack.mjs --registry` installs both exact versions into an empty npm cache.
- The 88-command matrix is still a mapping. Gateway behavior for those 88 tools stays in `ugreen-nas-mcp/test/catalog-behavior.test.js`; this repo runs that file instead of copying it. A live SDK `run()` implementation belongs beside `createUnc()` in the MCP repo.
- Live concurrency samples are still the two UGREENlink runs recorded at commit `74a17c5`. The client now backs off idempotent retries, lowers relay concurrency after consecutive transport errors, and can emit diagnostic events. Those mechanisms are unit-tested. They have not been re-measured on a NAS.
- MCP adapter module

## 0.2.1 (landed)

Landed:

- Generated field types for catalog messages, and `client.rpc.call` infers those types
- Downloads use a `.partial` file, do not overwrite a local path unless asked, and pass `AbortSignal` into the read
- Uploads, HTTP calls, and WebSocket streams share the client concurrency limit. `close()` aborts them
- Search iteration yields WebSocket frames as they arrive
- Release publishes with OIDC. A version is not treated as published until an anonymous `npm view` succeeds

Still open:

- npm 0.2.0 is anonymously installable and has no staged version waiting. 0.2.1 was not tagged
- UGREENlink was resolved once per client in this revision
- The 88-command matrix is still a mapping. Differential coverage is four read-only cases
- The live SHA-256 transfer is opt-in via `UGREEN_LARGE_BYTES`.
- MCP adapter module

## 0.2.0 (landed)

Landed:

- Overwrite upload, rename, copy, quota, tag deletion, and app install/update require confirmation
- A token is bound to a device id and endpoint. A damaged TLS pin file fails closed
- npm publish requires a matching version tag. A manual dry-run does not publish
- `client.rpc.call(service, method, request)` is indexed from the catalog and is not exposed as CLI or MCP tools
- `uploadFrom`, `uploadStream`, `downloadStream`, and `downloadTo` move file bytes without concatenating the whole file first
- `close()`, status, a per-client concurrency limit, `AbortSignal`, and retry only when `idempotent` is set
- `capabilities()` probes a few read calls and leaves write and delete as `unknown`
- `unc-diff` compares identity strings, volume counts, and CPU field shape

## 0.3.0 (not implemented)

- Filter MCP tools from `capabilities()` without probing writes
- An MCP adapter module outside the SDK core

## Out of scope

Web UI, a graphical client, a plugin market, an LLM inside the SDK, unpublished UGOS APIs, cloning the official CLI syntax, and splitting into more than the SDK and CLI packages.
