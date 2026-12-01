# MCP catalog parity matrix

Source MCP catalog: `ugreen-nas-mcp` `src/catalog.js` (**88** tools via `add(...)`).

Status rules (this repo today):

| Status | Meaning |
|--------|---------|
| `implemented` | SDK `sdkPath` **and** CLI `cliCommand` both exist |
| `partial` | SDK **or** CLI only, or SDK API is an approximate match |
| `missing` | No SDK method and no CLI command |

Programmatic data: `packages/sdk/src/catalog/mcp-parity.ts` (`MCP_PARITY`).

## Summary

| Metric | Count |
|--------|------:|
| Total MCP tools | 88 |
| Implemented | 17 |
| Partial | 35 |
| Missing | 36 |

### By category

| Category | Tools | Implemented | Partial | Missing |
|----------|------:|------------:|--------:|--------:|
| app | 9 | 0 | 5 | 4 |
| ctl | 11 | 2 | 5 | 4 |
| Docker | 18 | 3 | 4 | 11 |
| download | 7 | 0 | 5 | 2 |
| file | 26 | 3 | 9 | 14 |
| network | 2 | 2 | 0 | 0 |
| search | 1 | 0 | 1 | 0 |
| storage | 4 | 3 | 1 | 0 |
| system | 1 | 1 | 0 | 0 |
| taskmgr | 9 | 3 | 5 | 1 |

## Full matrix

| MCP id | Category | unc command | Mutation | Approval | SDK path | CLI command | Status |
|--------|----------|-------------|----------|----------|----------|-------------|--------|
| `nas_doctor` | system | `unc doctor` | no | no | client.ping | doctor | implemented |
| `nas_file_ls` | file | `unc file ls` | no | no | file.list | file ls | implemented |
| `nas_file_ls_root` | file | `unc file ls-root` | no | no | file.list | — | partial |
| `nas_file_stat` | file | `unc file stat` | no | no | file.stat | file stat | implemented |
| `nas_file_md5sum` | file | `unc file md5sum` | no | no | — | — | missing |
| `nas_file_sha256sum` | file | `unc file sha256sum` | no | no | — | — | missing |
| `nas_file_quota_get` | file | `unc file quota get` | no | no | file.getQuota | — | partial |
| `nas_file_getfattr` | file | `unc file getfattr` | no | yes | — | — | missing |
| `nas_file_du` | file | `unc file du` | no | no | — | — | missing |
| `nas_file_find` | file | `unc file find` | no | no | — | — | missing |
| `nas_file_cat` | file | `unc file cat` | no | no | file.read | file cat | implemented |
| `nas_file_mkdir` | file | `unc file mkdir` | yes | yes | file.mkdir | — | partial |
| `nas_file_rm` | file | `unc file rm` | yes | yes | file.remove | — | partial |
| `nas_file_touch` | file | `unc file touch` | yes | yes | file.createFile | — | partial |
| `nas_file_cp` | file | `unc file cp` | yes | yes | file.copyOrMove | — | partial |
| `nas_file_mv` | file | `unc file mv` | yes | yes | file.copyOrMove | — | partial |
| `nas_file_tee` | file | `unc file tee` | yes | yes | file.write | — | partial |
| `nas_file_quota_set` | file | `unc file quota set` | yes | yes | — | — | missing |
| `nas_file_upload` | file | `unc file upload` | yes | yes | — | — | missing |
| `nas_file_tag_list` | file | `unc file tag list` | no | no | file.listTags | — | partial |
| `nas_file_tag_get` | file | `unc file tag get` | no | no | — | — | missing |
| `nas_file_tag_add` | file | `unc file tag add` | yes | yes | — | — | missing |
| `nas_file_tag_delete` | file | `unc file tag delete` | yes | yes | — | — | missing |
| `nas_file_tag_file get` | file | `unc file tag file get` | no | no | — | — | missing |
| `nas_file_tag_filter` | file | `unc file tag filter` | no | no | — | — | missing |
| `nas_file_tag_file_add` | file | `unc file tag file add` | yes | yes | — | — | missing |
| `nas_file_tag_file_delete` | file | `unc file tag file delete` | yes | yes | — | — | missing |
| `nas_search_title` | search | `unc search title` | no | no | search.titleStream | — | partial |
| `nas_taskmgr_overview` | taskmgr | `unc taskmgr overview` | no | no | task.overview | task overview | implemented |
| `nas_taskmgr_cpu` | taskmgr | `unc taskmgr cpu` | no | no | task.cpu | task cpu | implemented |
| `nas_taskmgr_mem` | taskmgr | `unc taskmgr mem` | no | no | task.memory | task mem | implemented |
| `nas_taskmgr_gpu` | taskmgr | `unc taskmgr gpu` | no | no | — | — | missing |
| `nas_taskmgr_net` | taskmgr | `unc taskmgr net` | no | no | task.network | — | partial |
| `nas_taskmgr_disk` | taskmgr | `unc taskmgr disk` | no | no | task.disk | — | partial |
| `nas_taskmgr_volume` | taskmgr | `unc taskmgr volume` | no | no | task.volume | — | partial |
| `nas_taskmgr_process_ls` | taskmgr | `unc taskmgr process ls` | no | no | task.processes | — | partial |
| `nas_taskmgr_service_ls` | taskmgr | `unc taskmgr service ls` | no | no | task.services | — | partial |
| `nas_network_general` | network | `unc network general` | no | no | ctl.networkGeneral | ctl network | implemented |
| `nas_storage_disk_ls` | storage | `unc storage disk ls` | no | no | storage.disks | storage disks | implemented |
| `nas_storage_pool_ls` | storage | `unc storage pool ls` | no | no | storage.pools | storage pools | implemented |
| `nas_storage_volume_ls` | storage | `unc storage volume ls` | no | no | storage.volumes | storage volumes | implemented |
| `nas_ctl_user_ls` | ctl | `unc ctl user ls` | no | no | ctl.users | ctl users | implemented |
| `nas_ctl_group_ls` | ctl | `unc ctl group ls` | no | no | ctl.groups | — | partial |
| `nas_ctl_os_identity` | ctl | `unc ctl os identity` | no | no | ctl.osIdentity | ctl os-identity | implemented |
| `nas_ctl_os_update_status` | ctl | `unc ctl os update-status` | no | no | ctl.osUpdateStatus | — | partial |
| `nas_download_ls` | download | `unc download ls` | no | no | download.list | — | partial |
| `nas_docker_stats` | Docker | `unc docker stats` | no | no | — | — | missing |
| `nas_docker_gpu_check` | Docker | `unc docker gpu-check` | no | no | — | — | missing |
| `nas_storage_disk_smart` | storage | `unc storage disk smart` | no | yes | storage.smart | — | partial |
| `nas_network_iface_ls` | network | `unc network iface ls` | no | no | ctl.interfaces | ctl ifaces | implemented |
| `nas_ctl_hardware_fan` | ctl | `unc ctl hardware fan` | no | no | ctl.fanConfig | — | partial |
| `nas_ctl_hardware_beep` | ctl | `unc ctl hardware beep` | no | no | — | — | missing |
| `nas_ctl_hardware_cpu` | ctl | `unc ctl hardware cpu` | no | no | ctl.cpuConfig | — | partial |
| `nas_ctl_hardware_led` | ctl | `unc ctl hardware led` | no | no | — | — | missing |
| `nas_ctl_hardware_zram` | ctl | `unc ctl hardware zram` | no | no | — | — | missing |
| `nas_ctl_hardware_power` | ctl | `unc ctl hardware power` | no | no | ctl.powerConfig | — | partial |
| `nas_ctl_hardware_ups` | ctl | `unc ctl hardware ups` | no | no | — | — | missing |
| `nas_docker_ps` | Docker | `unc docker ps` | no | no | docker.containers | docker ps | implemented |
| `nas_docker_images` | Docker | `unc docker images` | no | no | docker.images | docker images | implemented |
| `nas_docker_compose_ls` | Docker | `unc docker compose ls` | no | no | docker.composeProjects | docker compose | implemented |
| `nas_docker_search` | Docker | `unc docker search` | no | no | — | — | missing |
| `nas_docker_port_check` | Docker | `unc docker port-check` | no | no | — | — | missing |
| `nas_docker_dir_check` | Docker | `unc docker dir-check` | no | no | — | — | missing |
| `nas_docker_logs` | Docker | `unc docker logs` | no | yes | docker.logs | — | partial |
| `nas_docker_compose_logs` | Docker | `unc docker compose logs` | no | yes | — | — | missing |
| `nas_docker_pull` | Docker | `unc docker pull` | yes | yes | — | — | missing |
| `nas_docker_start` | Docker | `unc docker start` | yes | yes | docker.start | — | partial |
| `nas_docker_stop` | Docker | `unc docker stop` | yes | yes | docker.stop | — | partial |
| `nas_docker_restart` | Docker | `unc docker restart` | yes | yes | docker.restart | — | partial |
| `nas_docker_compose_start` | Docker | `unc docker compose start` | yes | yes | — | — | missing |
| `nas_docker_compose_stop` | Docker | `unc docker compose stop` | yes | yes | — | — | missing |
| `nas_docker_compose_restart` | Docker | `unc docker compose restart` | yes | yes | — | — | missing |
| `nas_docker_compose_delete` | Docker | `unc docker compose delete` | yes | yes | — | — | missing |
| `nas_download_status` | download | `unc download status` | no | no | — | — | missing |
| `nas_download_pause` | download | `unc download pause` | yes | yes | download.pause | — | partial |
| `nas_download_resume` | download | `unc download resume` | yes | yes | download.resume | — | partial |
| `nas_download_retry` | download | `unc download retry` | yes | yes | — | — | missing |
| `nas_download_rm` | download | `unc download rm` | yes | yes | download.remove | — | partial |
| `nas_download_create` | download | `unc download create` | yes | yes | download.create | — | partial |
| `nas_app_ls` | app | `unc app ls` | no | no | app.list | — | partial |
| `nas_app_search` | app | `unc app search` | no | no | — | — | missing |
| `nas_app_get` | app | `unc app get` | no | no | — | — | missing |
| `nas_app_status` | app | `unc app status` | no | no | app.status | — | partial |
| `nas_app_start` | app | `unc app start` | yes | yes | app.start | — | partial |
| `nas_app_stop` | app | `unc app stop` | yes | yes | app.stop | — | partial |
| `nas_app_update` | app | `unc app update` | yes | yes | — | — | missing |
| `nas_app_uninstall` | app | `unc app uninstall` | yes | yes | — | — | missing |
| `nas_app_install` | app | `unc app install` | yes | yes | app.installStream | — | partial |

## Default gateway tools

These six ids are enabled by default in the MCP gateway (`catalog.js` `defaults`):

| MCP id | SDK (today) | CLI (today) | Status |
|--------|-------------|-------------|--------|
| `nas_doctor` | `client.ping` (+ `doctor` also probes ctl/task/storage) | `doctor` | implemented |
| `nas_ctl_os_identity` | `ctl.osIdentity` | `ctl os-identity` | implemented |
| `nas_taskmgr_overview` | `task.overview` | `task overview` | implemented |
| `nas_storage_disk_ls` | `storage.disks` | `storage disks` | implemented |
| `nas_storage_pool_ls` | `storage.pools` | `storage pools` | implemented |
| `nas_storage_volume_ls` | `storage.volumes` | `storage volumes` | implemented |

Generated from current `packages/sdk/src/api/*` and `packages/cli/src/commands/*` — not aspirational.


> Note: Row-level table may lag programmatic `MCP_PARITY`; trust `packages/sdk/src/catalog/mcp-parity.ts` + contract tests.
