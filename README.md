# UGREEN NAS CLI & SDK

用 TypeScript 和命令行管理绿联 **UGOS Pro** NAS。通过局域网或 UGREENlink 查询存储和设备状态、传输文件、管理 Docker 与应用。开源实现 OpenCLI，安装 npm 包即可使用，无需安装官方 `unc`。

[快速开始](#快速开始) · [与官方 unc 实测对比](#与官方-unc-实测对比) · [SDK API](docs/api.md) · [English](README.en.md)

> **高频查询用 SDK，终端操作用 CLI。** 在一台 DXP4800 的 UGREENlink 实测中，进程内 SDK 串行查询 100 次耗时 **7.64 秒**，官方 `unc` 逐次启动耗时 **29.09 秒**。同一轮的 256 MiB 上传和下载中，`unc` 吞吐更高、峰值内存更低。

| 我想做什么 | 怎么选 |
| --- | --- |
| 写 Node.js 服务、MCP 网关或定时轮询 | 使用 [`@inupedia/ugreen-nas-sdk`](https://www.npmjs.com/package/@inupedia/ugreen-nas-sdk)，按设备复用客户端 |
| 在终端查 NAS 状态，或把 JSON 接进 Shell 脚本 | 使用 [`@inupedia/ugreen-nas-cli`](https://www.npmjs.com/package/@inupedia/ugreen-nas-cli) 提供的 `ugreen-nas` 命令 |
| 跑依赖官方参数或输出的脚本，或做一次性大文件搬运 | 保留官方 `unc`，迁移前按实际命令和网络复测 |

## 快速开始

需要 **Node.js 20+**。在绿联云「个人中心 → 本地账号 → 访问与授权 → 访问令牌」创建令牌。 [绿联访问令牌指南](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)

```bash
npm install -g @inupedia/ugreen-nas-cli

export UGREEN_NAS_UGLINK_ID='your-ugreenlink-id'
export UGREEN_NAS_TOKEN='your-access-token'

ugreen-nas ping --json
ugreen-nas storage volumes --json
```

走局域网时，改用 `UGREEN_NAS_URL` 指定 NAS 的 HTTPS 地址和端口。遇到连接问题可运行 `ugreen-nas doctor --json`。本地开发可参考 [`.env.example`](.env.example)。

#### 管理本机设备配置

`auth login --endpoint <地址> --id <设备> --save-token` 校验并保存令牌。用 `auth list` 查看配置，`auth use <设备>` 设置默认项，`auth forget <设备>` 移除本机配置及其保存的令牌。完整的环境地址和令牌优先于默认配置。若只提供环境令牌，用 `UGREEN_NAS_DEVICE` 指定对应配置。

## 在 Node.js 中使用 SDK

```bash
npm install @inupedia/ugreen-nas-sdk
```

```ts
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'

const endpoint = process.env.UGREEN_NAS_URL || process.env.UGREEN_NAS_UGLINK_ID
const token = process.env.UGREEN_NAS_TOKEN
if (!endpoint || !token) throw new Error('请配置 NAS 地址和访问令牌')

const nas = new UgreenNasClient({ endpoint, token })
try {
  console.log(await nas.ctl.osIdentity())
  console.log(await nas.storage.volumes())
} finally {
  nas.close()
}
```

长驻服务可以为每台 NAS 保留一个客户端，在服务退出时调用 `close()`。 [SDK API](docs/api.md) · [MCP 集成](docs/migration/ugreen-nas-mcp.md)

## 与官方 `unc` 实测对比

历史样本使用同一台 **DXP4800 / UGOS Pro 1.22.1.0022**，从 **macOS arm64** 经 **UGREENlink** 访问。查询组对比 **进程内 SDK 0.2.2** 与 **官方 `unc` 0.1.61**。SDK 单次查询在预热后计时，读操作复用连接。官方 `unc` 每次启动一个进程，表中包含启动时间。

| 负载与指标 | 进程内 SDK | 官方 `unc` |
| --- | ---: | ---: |
| 单次预热后身份查询 | **74 ms** | 292 ms |
| 串行 100 次身份查询 · 总耗时 | **7.64 秒** | 29.09 秒 |
| 串行身份查询 · p50 / p95 | **76 / 88 ms** | 289 / 315 ms |
| 串行身份查询 · 成功数 | 100/100 | 100/100 |
| 256 MiB 上传 · 吞吐 / 峰值 RSS | 5.10 MiB/s / 131 MiB | **5.57 MiB/s / 21 MiB** |
| 256 MiB 下载 · 吞吐 / 峰值 RSS | 7.24 MiB/s / 161 MiB | **8.10 MiB/s / 27 MiB** |
| 两分钟低频读取 · 成功 / 发起 | 112/112 | 93/93 |

- **串行查询。** SDK 的总耗时约少 74%，p95 约少 72%。这是两种调用方式的端到端差异，包含进程启动和连接复用的影响。
- **并发和稳定性。** 首轮并发 4 的成功数为 SDK 76/100、`unc` 71/100，两边在复测均未获得成功响应。中继中断使并发吞吐无法可靠排名。压测还需核对令牌设置的每分钟请求上限和并发上限。两分钟低频读取仅覆盖短时可用性。 [绿联令牌配置](https://support.ugnas.com/knowledgecenter/detail/article/zh-CN/954)
- **文件传输。** 两边均通过字节数和 SHA-256 校验。峰值 RSS 包含各自进程的运行时内存。上传耗时包含哈希计算，吞吐数据适用于这次完整文件传输。
- **适用范围。** 表内查询数字适用于复用客户端的 SDK。局域网、其他固件和不同型号的结果需要单独测量。

[测试条件、复测结果与复现命令](docs/reports/p1-validation.md)

### 同场加测本项目 CLI

用提交 `8c7c3a2` 构建 SDK 和 `ugreen-nas`，在同款设备、固件和 UGREENlink 路径上复测。查询使用固定的已解析中继地址，设置 5 秒请求超时，SDK 关闭重试。两个 CLI 每次都启动新进程。

| 身份查询 | 进程内 SDK | 本项目 `ugreen-nas` | 官方 `unc` 0.1.61 |
| --- | ---: | ---: | ---: |
| 首次请求 · 各测 1 次 | 261 ms | 360 ms | 269 ms |
| 串行 20 次 · p50 / p95 | **76 / 82 ms** | 364 / 390 ms | 289 / 313 ms |
| 串行 20 次 · 总耗时 | **1.50 秒** | 7.45 秒 | 5.84 秒 |

三种方式的 20 次身份查询都成功。这个样本里，`ugreen-nas` 的单次进程调用慢于官方 `unc`，SDK 的延迟优势出现在客户端预热和复用后。首行的 SDK 在计时前已解析中继地址，样本量为 1。附带的目录探测中，两个项目入口各成功 3/3，官方 `unc file ls-root` 成功 0/3，脚本因此以状态 1 退出。目录命令按各自接口发起，结果用于排查该次兼容性问题。

已配置 NAS 访问令牌并将官方 `unc` 加入 PATH 后，可复现这组查询：

```bash
pnpm build
UGREEN_BENCH_COUNT=20 UGREEN_BENCH_ROUNDS=1 UGREEN_BENCH_OP_COUNT=3 \
  UGREEN_BENCH_CONCURRENCY=1 UGREEN_BENCH_STABILITY_SECONDS=0 \
  UGREEN_BENCH_TIMEOUT_MS=5000 node --env-file=.env scripts/benchmark-unc.mjs
```

## 为什么在服务里用 SDK

| 维度 | 进程内 SDK | 官方 `unc` |
| --- | --- | --- |
| 接入成本 | 安装 npm 包，在 Node.js 20+ 中直接调用 API | 安装官方二进制，在终端执行或由服务启动子进程 |
| 返回值和异常 | TypeScript 请求与响应类型、结构化 `OpenCLIError`、流式结果 | 命令行输出、JSON 与退出状态，调用方负责处理 |
| 连接和请求控制 | 客户端复用连接，可设置超时、并发上限和取消请求。适用的只读请求可重试，UGREENlink 可刷新中继 | 每次命令独立执行，服务集成时可在外层调度子进程 |
| 诊断 | 可订阅请求耗时、队列、DNS、TLS、重试和中继事件 | 可在终端运行 `unc doctor` 并收集命令输出 |
| 命令兼容与部署 | CLI 接受部分官方参数和命令形式，例如 `--format=json`、`ctl os identity` | 继续使用已有的官方命令、参数和安装流程 |

## 设备、权限与安全

- **设备覆盖。** 已在 DXP4800、UGOS Pro 1.22.1.0022、UGREENlink 上验证设备、存储、任务、应用、Docker、文件等操作。可用功能取决于 NAS 型号、固件和令牌权限。 [真机覆盖矩阵](docs/reports/coverage-matrix.md)
- **TLS。** 默认验证证书。局域网使用自签名证书时，可通过 SDK 的 `tofu` 模式在发送令牌前固定证书。 [TLS 配置](docs/api.md#construct-a-client)
- **变更保护。** CLI 高风险操作需要 `--yes`。显式选择 `--device` 时，环境变量指向其他设备会触发 `device_mismatch`。RPC 支持预演时，`--dry-run` 会请求服务端预演。
- **MCP。** [UGREEN NAS MCP](https://github.com/Inupedia/ugreen-nas-mcp) 在进程内使用本 SDK。88 项映射涵盖网关接口，具体操作以真机覆盖和账户权限为准。

[MIT 许可证](LICENSE) · [更新记录](CHANGELOG.md) · [OpenCLI 与 Protobuf 致谢](packages/sdk/NOTICE-dsh-ugreen-nas.txt)
