# Protocol research notes

## Sources

| Project | License | Relevance |
|---------|---------|-----------|
| [BuvkB/dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas) | MIT | Primary OpenCLI reference (transport, codec, catalog) |
| [Inupedia/ugreen-nas-mcp](https://github.com/Inupedia/ugreen-nas-mcp) | MIT | Command catalog / unc contract for migration |
| [metaneutrons/ugos-cli](https://github.com/metaneutrons/ugos-cli) | GPL-3.0-or-later | Legacy JSON web API only — **no code reuse** |

## OpenCLI summary

- Unary: `POST https://<host>/ugreen/opencli/v1/<socket_id>/<Service>/<Method>`
- Body: raw protobuf (`application/x-protobuf`)
- Auth: `Authorization: Bearer ugpoa_v1.<id>.<secret>` only
- Stream: WebSocket subprotocol `ugreen.opencli.grpc-stream.v1`
  - `0x01` DATA, `0x02` HALF_CLOSE, `0x03` CANCEL, `0x13` STATUS
- UGREENlink: `POST https://api.ugnas.com/api/p2p/v2/ta/nodeInfo/byAlias` → `https://<alias>.<relayDomain>`
- Default LAN port for bare IP: `9443`

## License policy

- Project license: MIT
- Substantial adaptations from dsh-ugreen-nas retained under MIT with NOTICE
- catalog.json bundled with attribution (schema extracted from UGOS binaries for interoperability)
- No GPL code from ugos-cli is included

## TLS policy (this project)

- Default: `strict` (certificate verification ON)
- LAN self-signed: `tofu` pin store under `~/.config/ugreen-nas/tls-pins.json`
- `insecure` only via explicit opt-in (never default)
