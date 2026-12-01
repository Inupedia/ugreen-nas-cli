# Protocol / firmware compatibility updates

OpenCLI message schemas are not published as `.proto` files by UGREEN. This project ships a compact JSON catalog (`packages/sdk/data/catalog.json`) derived from UGOS application binaries (via the MIT-licensed approach documented by [dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas)).

## When to refresh

- NAS firmware upgrade changes OpenCLI methods or message fields
- New app sockets appear under `/ugreen/opencli/v1/`
- Live calls start returning `decode_failed` or `unimplemented`

## Recommended process

1. On a device you administer, extract FileDescriptorProto blobs from UGOS `*_serv` ELF binaries (see upstream `scripts/extract-descriptors.go` in dsh-ugreen-nas).
2. Merge per-app descriptors into `packages/sdk/data/catalog.json`.
3. Record `ugosVersion` / extraction date in `docs/reports/catalog-version.md`.
4. Run `pnpm test:unit` and `pnpm live:smoke` against the upgraded NAS.
5. Update `docs/reports/coverage-matrix.md` for any newly available or removed methods.

## Compatibility policy

- SDK remains forward-tolerant where possible (skip unknown protobuf fields).
- Breaking catalog changes bump the SDK minor/major version and are noted in CHANGELOG.
- Official `unc` is only a development differential baseline, never a runtime dependency.
