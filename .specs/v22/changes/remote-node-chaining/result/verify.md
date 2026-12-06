# 验证记录

> 对应[规格](../spec.md)验收标准与[实施记录](./build.md)。本文件只记录本次实际执行的命令与结果，未执行的项目如实标注。

## 执行环境

- Node：见 `node -v`（本次会话为 Node 24 系列）
- 包管理器：pnpm（`packageManager: pnpm@12.11.2`）
- 分支：`feat/token-based-purplemux-chaining`（工作区 `~/.purplemux/worktrees/ws-oiKJYa/feat-token-based-purplemux-chaining`）

## 已执行的检查

| 命令 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0，无输出 |
| `pnpm lint` | 通过，无 error/warning（仅 Browserslist 数据过期提示） |
| `pnpm build` | 通过：Next.js 构建完成并输出路由表，post-build 步骤完成，tsup 打包 `dist/server.js` 成功（1.53 MB） |
| `pnpm vitest run`（新增 7 个文件） | 通过：40 个用例全部通过 |
| `pnpm test`（全量） | 未全绿：见下方说明 |

### 新增测试

```
tests/unit/lib/remote-node-protocol.test.ts   路由判定、URL/名称/token 校验、公开投影不含 token
tests/unit/lib/remote-nodes.test.ts           注册表增删改查、0600 写入、校验错误码、损坏文件备份
tests/unit/lib/remote-node-client.test.ts     token 头、401/3xx/5xx/超时/传输失败/协议版本不兼容的映射
tests/unit/lib/remote-node-overview.test.ts   本机概览、单节点失败隔离、概览缓存
tests/unit/lib/remote-node-proxy.test.ts      代理注入 token、不转发 Cookie/Host、丢弃 Set-Cookie、401 映射、非 API 路径拒绝、不可达映射
tests/unit/lib/remote-node-proxy-ws.test.ts   WS 代理注入 token、上游未就绪时的消息缓存、双向转发、断连传播、上游拒绝 token 时关闭
tests/unit/api/nodes.test.ts                  列表不返回 token、创建/删除/404、Cache-Control: no-store
```

结果：`Test Files 7 passed (7) / Tests 40 passed (40)`。

### 全量测试的失败情况

全量 `pnpm test` 的结果在不同运行间有波动：

- 一次运行：`Test Files 1 failed | 259 passed | 2 skipped (262)`，`Tests 1 failed | 2602 passed | 15 skipped (2618)`
- 另一次运行：`Test Files 3 failed | 257 passed | 2 skipped (262)`，`Tests 9 failed | 2594 passed | 15 skipped (2618)`

失败集中在 `tests/unit/lib/terminal-keys-ui.test.ts` 与 `tests/unit/lib/terminal-write-queue.test.ts`，报错为 `Test timed out in 5000ms`（例如 64 MiB xterm 解析用例耗时 5044ms）与由此引发的 `overlapping act() calls` 连锁失败。使用 `--maxWorkers=4` 复跑结果相同。

判定与本次改动无关的依据：

1. 这两个文件不引用本次改动的任何模块（仅 `@/lib/terminal-write-queue`、`@xterm/xterm`、`@/components/features/workspace/terminal-key-bar` 等）。
2. 单独运行时全部通过：`pnpm vitest run tests/unit/lib/terminal-write-queue.test.ts tests/unit/lib/terminal-keys-ui.test.ts` → `Test Files 2 passed (2) / Tests 18 passed (18)`，耗时 17.69s，单个用例已逼近 5s 默认超时。

**未验证**：未在基线提交上运行全量测试，因此不能断言这两个用例在本次改动前一定通过；结论仅限于“失败与本需求改动的模块无关，且属于超时型失败”。

为隔离本次新增的节点区请求，三个受影响的既有测试补充了 mock：

- `tests/unit/lib/mobile-group-touch-drag.test.ts`、`tests/unit/lib/session-layout-loading.test.ts`：mock `@/components/layout/sidebar-nodes`（原用例断言 `fetch` 未被调用或统计 `/api/layout` 请求数，节点区会额外发起 `/api/nodes/overview` 与 `/api/nodes/active`）。
- `tests/unit/lib/app-config-hydration.test.ts`：mock `@/components/features/remote-nodes/remote-node-store-sync`（`_app` 现在挂载活动节点同步组件，会发起 `/api/nodes/active`）。

## 双实例实机验收（2026-12-06）

### 拓扑

| 角色 | 位置 | 运行方式 |
| --- | --- | --- |
| A | 本机（Linux，Node 24.21.0） | 本工作区源码 `pnpm build` 后 `pnpm start`，`HOME=/tmp/pmux-e2e/a PORT=8031 HOST=127.0.0.1`，测试用 `AUTH_PASSWORD` 注入 |
| B | dev-computer（SSH，hostname `VLNX113190007`，Node 26.7.0） | 同一源码 rsync 到 `~/pmux-e2e/app`，`pnpm install --frozen-lockfile && pnpm build` 后 `pnpm start`，`HOME=/tmp/pmux-e2e/b PORT=8023 HOST=127.0.0.1` |

- A 通过 `ssh -N -L 18022:127.0.0.1:8023 dev-computer` 访问 B，注册的节点地址为 `http://127.0.0.1:18022`。
- 两个实例均报告 `version: 0.5.19`、`apiVersion: 1`（本次未 bump 版本）。
- 两侧均使用隔离 HOME，未改动本机或 dev-computer 上现有 purplemux 的 `~/.purplemux` 数据；dev-computer 上原有的 8022 实例未重启、未修改。
- 共享 tmux socket `purple` 是既有实现约束；测试产生的会话在结束时已清理，`tmux -L purple ls` 无残留。

### 执行

脚本：[`e2e-dual-instance.mjs`](./e2e-dual-instance.mjs)。该脚本需要两个正在运行的实例与真实 token，未纳入 `pnpm test`。

```
A_URL=http://127.0.0.1:8031 B_URL=http://127.0.0.1:18022 \
A_TOKEN=<A 的 ~/.purplemux/cli-token> B_TOKEN=<B 的 ~/.purplemux/cli-token> \
AUTH_PASSWORD=<A 的登录口令> node .specs/v22/changes/remote-node-chaining/result/e2e-dual-instance.mjs
```

结果：`RESULT 25/25 passed`。覆盖项：

| 检查 | 结果 |
| --- | --- |
| A、B `/api/health` 可达，`apiVersion: 1` | 通过 |
| 在 A 注册 B（`POST /api/nodes`） | 通过 |
| 节点列表与创建响应均不含 B 的 token | 通过 |
| 测试连接完成 peer 握手（`apiVersion`/`hostname`） | 通过 |
| 选择节点后下发 `pmux-node` Cookie | 通过 |
| 经 A 的 `GET /api/workspace` 与 B 直连响应完全一致 | 通过 |
| 经 A 创建的工作区写入 B 的隔离 HOME（`/tmp/pmux-e2e/b`），A 本地注册表不受影响 | 通过 |
| 概览报告节点在线并包含 B 的工作区 | 通过 |
| A 的登录与带活动节点的 SSR 首页包含 B 的工作区数据，且不含 B 的 token | 通过 |
| 无 A 会话/令牌时，代理请求返回 `401 UNAUTHORIZED` | 通过 |
| B 拒绝 token 时映射为 `502 NODE_AUTH_FAILED`，不触发 A 登出 | 通过 |
| 节点不可达时映射为 `502 NODE_UNREACHABLE`；SSR 离线页正常渲染 | 通过 |
| 无效 `pmux-node` Cookie 在 SSR 时被清除（`Max-Age=0`） | 通过 |
| 经 A 到 B 的终端 WebSocket：建立连接、收到初始输出、输入 `echo` 回显、发送 resize 帧、结束会话 | 通过 |

### 本次实机验收未覆盖

| 项 | 说明 |
| --- | --- |
| RN-06 侧边栏聚合与点击远程工作区跳转 | 未用浏览器操作，仅验证了数据链路和 SSR 数据 |
| RN-07 “不闪现本机工作区”的视觉表现 | SSR 返回的是 B 的数据；未在浏览器观察首帧 |
| RN-10 多标签切换一致性 | 需要浏览器多标签 |
| RN-11 本机能力隐藏（设置分区、顶栏徽标） | 客户端渲染逻辑，未用浏览器验收 |
| RN-04 终端在 xterm 中的交互与重连 | 仅验证到代理协议层（帧转发、初始输出、回显、resize） |
| RN-09 浏览器抓包 | 头过滤由单测覆盖，实机代理通过；未做浏览器 DevTools 抓包 |

### 清理

验收结束后已停止 A、B 与 SSH 隧道，删除两侧 `/tmp/pmux-e2e`；dev-computer 上的源码副本 `~/pmux-e2e` 一并删除。该副本依赖安装与构建不影响全局 `purplemux-improved@0.5.19`。
