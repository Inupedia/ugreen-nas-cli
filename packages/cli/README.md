# @inupedia/ugreen-nas-cli

CLI for UGREEN NAS, built on `@inupedia/ugreen-nas-sdk`.

```bash
ugreen-nas ping --json
ugreen-nas doctor
ugreen-nas file ls /volume1
```


### Manage saved devices

Use `ugreen-nas auth login --endpoint <address> --id <id> --save-token` to verify and save a profile. Use `auth list` to inspect profiles, `auth use <id>` to select the default, and `auth forget <id>` to remove the local profile and its saved token. An environment endpoint plus token takes priority over the default. If only the token is supplied in the environment, bind it to a profile with `UGREEN_NAS_DEVICE`.
