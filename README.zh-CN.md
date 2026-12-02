# ugreen-nas-cli

独立开源的**绿联 NAS SDK** 与 **CLI**，原生实现 UGOS Pro **OpenCLI** 协议 —— **运行时不依赖官方 `unc`**。

| 包 | 说明 |
|----|------|
| [`@inupedia/ugreen-nas-sdk`](./packages/sdk) | 协议、认证、连接管理与 NAS 业务接口 |
| [`@inupedia/ugreen-nas-cli`](./packages/cli) | 基于 SDK 的命令行工具 |

[English](./README.md)

## 状态

`0.2.2` 已发布到 npm。当前源码的 CLI 也能接受官方 `unc` 的参数形式（`--format=json`、`ctl os identity`、`taskmgr overview`）。ugreen-nas-mcp 默认在进程内调用 SDK，只有显式指定时才用官方 `unc` 兜底。`0.2.2` tag 之后的提交还没有单独的 npm 版本。

目前的真机记录只有 DXP4800、UGOS Pro 1.22.1.0022、UGREENlink 这一组，不能写成全型号兼容。ugreen-nas-mcp 目录 **88/88** 已映射到 SDK+CLI。这是命令映射。88 项网关行为测试留在 `ugreen-nas-mcp`，用 `node scripts/mcp-behavior.mjs` 运行，不在这里再写一份。性能和兼容性报告除了版本号，还会带上 git commit。详见[功能覆盖矩阵](./docs/reports/coverage-matrix.md)、[路线图](./docs/roadmap.md)与[遗留问题](./docs/reports/remaining-issues.md)。

`--device` 只使用该配置里的设备。环境变量指向另一台 NAS 时返回 `device_mismatch`，不会静默切换。删除、覆盖、移动、停止容器、卸载应用需要 `--yes`。`--dry-run` 仅在 RPC 带 `is_dry_run` 时是服务端预演，否则是本地计划。

## 快速开始

```bash
pnpm install
pnpm build

export UGREEN_NAS_UGLINK_ID=你的ID
export UGREEN_NAS_TOKEN=ugpoa_v1....

pnpm cli -- ping --json
pnpm cli -- doctor --json
```

将 `.env.example` 复制为 `.env`（已被 gitignore）。

## TLS

- `strict`（默认）：校验证书
- `tofu`：局域网自签证书首次信任并钉扎
- `insecure`：仅显式开启，不为兼容默认关闭校验

## 许可证

MIT。OpenCLI 核心参考自 [BuvkB/dsh-ugreen-nas](https://github.com/BuvkB/dsh-ugreen-nas)（MIT），见 `packages/sdk/NOTICE-dsh-ugreen-nas.txt`。不引入 GPL 代码。
