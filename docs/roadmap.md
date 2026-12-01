# Roadmap

Positioning: SDK first, CLI second, MCP ready. This is a plan. Items below say what is present in this repository and what is still missing.

## 0.1.1 (landed)

- Certificate pin is checked before the token is sent
- Explicit device selection cannot be replaced by another NAS in the environment
- R2/R3 operations require `confirm` / `--yes`. Dry-run is labeled server or local plan
- CI covers three operating systems. A tag publishes the SDK, then the CLI

## 0.2.2 (this release)

Landed:

- Unique download temp files and rename that puts the previous file back if the replacement fails
- HTTP response errors, early close, and a 32 MiB body limit
- UGREENlink relay refresh after network or timeout failures, with a retry only for idempotent reads
- `rpc.call` is strict. `rpc.callRaw` is the dynamic escape hatch. Domain methods return generated message types

Still open:

- npm 0.2.2 is not tagged. Trusted Publishers must be saved on both packages before that tag
- The 88-command matrix is still a mapping. Differential coverage is four read-only cases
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
- A gigabyte transfer with a live SHA256 check is opt-in (`UGREEN_LARGE_BYTES`) and has not been run as a default test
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
