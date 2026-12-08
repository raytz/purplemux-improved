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
| `pnpm vitest run`（新增 8 个文件） | 通过：49 个用例全部通过 |
| `pnpm test`（全量） | 修复前有超时型波动（见下方说明）；修复后复跑全绿：263 个文件通过、2620 个用例通过 |

### 新增测试

```
tests/unit/lib/remote-node-protocol.test.ts   路由判定、URL/名称/token 校验、公开投影不含 token
tests/unit/lib/remote-nodes.test.ts           注册表增删改查、0600 写入、校验错误码、损坏文件备份
tests/unit/lib/remote-node-client.test.ts     token 头、401/3xx/5xx/超时/传输失败/协议版本不兼容的映射
tests/unit/lib/remote-node-overview.test.ts   本机概览、单节点失败隔离、成功/失败结果缓存
tests/unit/lib/remote-node-page.test.ts       远程首屏语言取本机 locale、离线时不伪造认证状态
tests/unit/lib/remote-node-proxy.test.ts      代理注入 token、不转发 Cookie/Host、丢弃 Set-Cookie、401 映射、非 API 路径拒绝、不可达映射
tests/unit/lib/remote-node-proxy-ws.test.ts   WS 代理注入 token、上游未就绪时的消息缓存、双向转发、断连传播、上游拒绝 token 时关闭
tests/unit/api/nodes.test.ts                  列表不返回 token、创建/删除/404、Cache-Control: no-store
```

结果：`Test Files 8 passed (8) / Tests 49 passed (49)`。

### 全量测试的失败情况

全量 `pnpm test` 的结果在不同运行间有波动：

- 一次运行：`Test Files 1 failed | 259 passed | 2 skipped (262)`，`Tests 1 failed | 2602 passed | 15 skipped (2618)`
- 另一次运行：`Test Files 3 failed | 257 passed | 2 skipped (262)`，`Tests 9 failed | 2594 passed | 15 skipped (2618)`

失败集中在 `tests/unit/lib/terminal-keys-ui.test.ts` 与 `tests/unit/lib/terminal-write-queue.test.ts`，报错为 `Test timed out in 5000ms`（例如 64 MiB xterm 解析用例耗时 5044ms）与由此引发的 `overlapping act() calls` 连锁失败。使用 `--maxWorkers=4` 复跑结果相同。

判定与本次改动无关的依据：

1. 这两个文件不引用本次改动的任何模块（仅 `@/lib/terminal-write-queue`、`@xterm/xterm`、`@/components/features/workspace/terminal-key-bar` 等）。
2. 单独运行时全部通过：`pnpm vitest run tests/unit/lib/terminal-write-queue.test.ts tests/unit/lib/terminal-keys-ui.test.ts` → `Test Files 2 passed (2) / Tests 18 passed (18)`，耗时 17.69s，单个用例已逼近 5s 默认超时。

**未验证**：未在基线提交上运行全量测试，因此不能断言这两个用例在本次改动前一定通过；结论仅限于“失败与本需求改动的模块无关，且属于超时型失败”。

修复之后（2026-12-06）的全量复跑为 `Test Files 263 passed | 2 skipped (265)`、`Tests 2620 passed | 15 skipped (2635)`，退出码 0，未再出现上述超时。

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

## 代码审查修复复验（2026-12-06）

审查提出的 6 项确认问题已修复，修复明细见 [build.md](./build.md)。另有 4 项经核对判定不成立，未做改动：WS 代理不需要转发 `x-pmux-session`（仅 HTTP 端点读取该头）、远程模式下设置页作用于 B 属于既定代理语义、`socket.setTimeout` 会覆盖同一 socket 的超时而非累加、`peer-info` 的字段校验强于规格要求。

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过 |
| `pnpm lint` | 通过（仅 Browserslist 数据过期提示） |
| 远程节点相关 8 个测试文件 | 通过：49 个用例 |
| `pnpm test`（全量） | 通过：263 个文件、2620 个用例 |
| `pnpm build` | 通过：`dist/server.js` 1.53 MB |
| dev-computer 重新同步源码并 `pnpm build` | 通过 |
| 双实例验收脚本重跑（A 本机 ↔ B dev-computer） | 通过：26/26 |

修复带来的行为变化：

- 切换节点前会复查 B 的协议版本；不兼容时返回 `502 NODE_INCOMPATIBLE` 且不改变当前选择，节点不可达时仍允许切换以展示离线页。
- 远程首屏的界面语言固定为 A 的本机 locale，翻译目录同样取 A。
- 远程不可达时首屏不再呈现“未设置密码”的伪造状态。
- 离线节点的概览结果进入 3 秒缓存，轮询不再每次等待 1.5 秒超时。
- 测试连接在本机返回 401/500 时提示 HTTP 状态，不再误报为远程节点异常。
- `remote-nodes.json` 读取失败（非 `ENOENT`）不再被缓存为空，且恢复可读前拒绝写入。

## 第二轮代码审查修复复验（2026-12-06）

第二轮审查提出 10 项，核对后修复 9 项；`401/403 → NODE_AUTH_FAILED` 一项按 `detail/api.md` 的既有约定判定不成立，未改动。修复明细见 [build.md](./build.md)。

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过 |
| `pnpm lint` | 通过（仅 Browserslist 数据过期提示） |
| 远程节点相关 11 个测试文件 | 通过：61 个用例 |
| `pnpm test`（全量） | 通过：266 个文件、2632 个用例（15 个既有跳过） |
| `pnpm build` | 通过：构建路由含 `/api/config/locale`，`dist/server.js` 1.53 MB |
| dev-computer 重新同步源码并 `pnpm build` | 通过 |
| 双实例验收脚本重跑（A 本机 ↔ B dev-computer） | 通过：39/39 |

本次新增的实机检查：

| 检查 | 结果 |
| --- | --- |
| `remote-nodes.json` 变为不可读时 `/api/nodes/active` 不清除 `pmux-node` Cookie | 通过 |
| 概览中的远程节点名称保持 A 配置的 `dev-computer` | 通过 |
| 远程模式下 `PATCH /api/config/locale` 写入 A（`ja`），B 保持 `en` | 通过 |
| 远程 SSR 页面使用 A 的 locale（`ja`），代理的 `/api/config` 仍返回 B 配置 | 通过 |
| 假旧版节点（`peer-info` 404）：测试连接与切换均报告 `NODE_INCOMPATIBLE` | 通过 |
| 绝对形式 WS 握手（`GET http://<evil>/api/sync`）被转发到节点而非请求行中的主机 | 通过（evil 连接数 0，A 返回 101） |
| 绝对形式 HTTP 请求不触达请求行中的主机 | 通过（evil 连接数 0） |
| 删除活动节点返回 `Max-Age=0`，随后请求回退到 A 本机数据 | 通过 |

未覆盖：删除后 toast 的实际视觉、RHF 表单的浏览器交互、xterm 交互与多标签一致性仍需浏览器验收；本轮只验证到接口、SSR 与协议层。

验收结束后已停止 A、B 与 SSH 隧道，删除两侧隔离 HOME、源码副本与临时文件；dev-computer 的既有实例未受影响。

## 第三轮代码审查修复复验（2026-12-07）

第三轮提出的 14 项 Important 问题已全部修复，明细见 [build.md](./build.md)。本轮在 rebase 到 `origin/main`（含 `basePath` 支持）后执行：

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0 |
| `pnpm lint` | 通过（仅 Browserslist 数据过期提示） |
| `pnpm test`（全量） | 通过：`Test Files 277 passed | 1 skipped (278)`，`Tests 2796 passed | 15 skipped (2811)`；CLI 测试 175/175 |
| `pnpm build` | 通过：路由表含 `/api/config/locale`，`dist/server.js` 1.56 MB |
| 远程节点相关测试（重点复跑） | 通过：协议、客户端、代理、WS、注册表、首屏、locale、CLI token 用例 |

本轮新增的自动化覆盖：

| 行为 | 测试 |
| --- | --- |
| 字节长度不符的 token 不抛异常并返回 `false` | `tests/unit/lib/cli-token.test.ts` |
| 非 Latin-1 token 被拒绝，`\x80`–`\xff` 被接受 | `remote-node-protocol.test.ts` |
| 来源地址过滤（`text/plain 403`）映射 `NODE_ACCESS_DENIED` | `remote-node-proxy.test.ts`、`remote-node-client.test.ts` |
| `304` 原样透传 | `remote-node-proxy.test.ts` |
| `/api/config` 与 `/api/sync` 投影，不暴露 Agent 凭据 | `remote-node-proxy.test.ts`、`remote-node-proxy-ws.test.ts` |
| 200 但 `apiVersion` 非法的 peer 信息判定不兼容 | `remote-node-client.test.ts` |
| 并发读取不覆盖较新的写入 | `remote-nodes.test.ts` |
| 远程 hydrate 保留本机 env/通知/编辑器/locale，仅应用外观 | `remote-node-locale.test.ts` |
| 远程离线首屏不伪造认证状态 | `remote-node-page.test.ts` |

未执行：本轮未重新运行双实例实机验收（需要 A/B 两台机器与隧道），也未做浏览器验收。因此 `basePath` 部署、IPv6 节点地址、远程模式关闭认证/通知分区的界面表现，以及终端对 `4001`/`node-*` 关闭原因的显示，只有单元测试与源码检查支撑，没有实机结论。

## 整体复审复验（2026-12-07）

后台整体审查补充发现 7 项边界问题，均已修复并重新检查：

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0 |
| `pnpm lint` | 通过；仅 Browserslist 数据过期提示 |
| 远程节点、API 节点、basePath、终端关闭处理与配置相关重点测试 | 通过：14 个文件、105 个用例 |
| `pnpm build` | 通过：`dist/server.js` 1.56 MB |
| `pnpm vitest run`（全量） | 通过：`Test Files 278 passed | 1 skipped (279)`，`Tests 2802 passed | 15 skipped (2817)`。同日的另一轮并行运行中 `terminal-keys-ui` 与 `terminal-write-queue` 出现 12 个超时失败，这两个文件单独运行全部通过（18/18），属于该套件既有的超时波动，与本次远程节点改动无关 |

修复覆盖：Codex launch args 本机隔离、远程 Agent/System 设置隔离、历史非法 token 保留、WS close reason 字节限制、远程配置标记（`remote: true`）与对应 hydrate 行为、注册表不可读提示、TAB token，以及本轮深度审查的 13 项（tmux 重置本机化、远程不提供本机安装、元数据 IPv6 拦截、瞬时故障重连、握手缓冲字节预算、写入失败提示、配置响应大小上限、写操作信封、preflight 统一跳过、工具检查页本机 preflight、外部侧边栏项过滤、概览按可见性刷新、`proxy-*` 头丢弃）。

过程中的返工：早期用“缺少本机字段”推断远程 payload，导致 `codex-environment-store` 与 `region-typography` 的既有用例失败；改为显式 `remote: true` 标记后，全量测试恢复通过。

第三轮修复后的双实例实机验收和浏览器验收仍未执行。

## PR 审查第四轮修复复验（2026-12-08）

PR #109 上 2026-12-08 的复审提出 5 项 important 与 9 项 nit，全部核对并修复，明细见 [build.md](./build.md)。本轮基于合并了 `origin/main`（`85f6a757`）后的分支执行：

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0 |
| `pnpm lint` | 通过；仅 Browserslist 数据过期提示 |
| `pnpm build` | 通过：`dist/server.js` 1.56 MB |
| `pnpm vitest run`（全量） | 通过：`Test Files 278 passed | 1 skipped (279)`，`Tests 2814 passed | 15 skipped (2829)`，退出码 0 |
| 远程节点、布局与配置相关重点测试 | 通过：客户端、代理、协议、概览、首屏、locale、require-auth、页面壳、侧边栏、移动端导航共 20 个文件 |

本轮新增的自动化覆盖：

| 行为 | 测试 |
| --- | --- |
| `Connection` 命名头（`Connection: keep-alive, X-Trace` + `x-trace`）不转发到节点 | `remote-node-proxy.test.ts` |
| 首屏数据按字段规范化：非法条目丢弃、`directories`/列表/`order` 规范化、`groups` 非数组与 `config` 非对象返回 `NODE_BAD_RESPONSE` | `remote-node-client.test.ts` |
| 概览同一节点并发请求共享一次上游调用 | `remote-node-overview.test.ts` |
| NAT64（`64:ff9b::...`）与 IPv4 转换（`::ffff:0:...`）元数据写法被拒绝 | `remote-node-protocol.test.ts` |
| 次要页面远程投影：有活动节点时套用外观投影，Cookie 指向未知节点时回退本机 | `require-auth-config.test.ts`、`remote-node-page.test.ts`（`buildRemoteSecondaryConfig`） |
| B 时钟落后的远程载荷仍被应用（豁免本机时间戳守卫） | `remote-node-locale.test.ts` |

过程中的返工：`fetchPeerInitialData` 最初把非数组 `groups` 规范化为空列表，与“结构非法即拒绝”的约定不符，改为显式返回 `NODE_BAD_RESPONSE`；`isRecord` 原先放行数组，已收紧。

未执行：本轮未重新运行双实例实机验收，也未做浏览器验收。跨标签广播的水合窗口行为、次要页面投影的实机表现、600 秒空闲超时对长报告端点的实际效果、移动端外部项过滤的视觉表现，目前只有单元测试与源码检查支撑。

## 整体审查修复复验（2026-12-08）

`/code-review max` 提出 15 项，核对后修复 14 项；WS 握手探测一项判定不成立（见 [build.md](./build.md)）。

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0 |
| `pnpm lint` | 通过；仅 Browserslist 数据过期提示 |
| `pnpm vitest run`（全量） | 第一次运行 `terminal-keys-ui` 有 1 个超时失败（该文件与本次改动无关，单独运行 18/18 通过）；复跑全绿：`Test Files 278 passed | 1 skipped (279)`，`Tests 2820 passed | 15 skipped (2835)`，退出码 0 |
| 远程节点、配置与节点接口重点测试 | 通过：客户端、代理、协议、首屏、locale、require-auth、节点接口、WS 代理共 10 个文件、83 个用例 |

本轮新增的自动化覆盖：

| 行为 | 测试 |
| --- | --- |
| 元数据主机尾点（`metadata.google.internal.`、`169.254.169.254.`）被拒绝 | `remote-node-protocol.test.ts` |
| `/api/keybindings` 为本机专属路径 | `remote-node-protocol.test.ts` |
| 认证类 JSON 403 映射 `NODE_AUTH_FAILED`，非认证 JSON 403（`transcript-access-denied`）原样透传 | `remote-node-proxy.test.ts`、`remote-node-client.test.ts` |
| 侧边栏项缺字段被丢弃、快捷提示缺 `prompt` 被丢弃 | `remote-node-client.test.ts` |
| 远程载荷按节点时钟彼此排序，迟到的旧响应不回退；显式 `null` 清空主题 | `remote-node-locale.test.ts` |
| SSR 远程配置带 `remote: true`，次要页面外观请求超时 1.5 秒 | `remote-node-page.test.ts` |
| 次要页面下发 `activeRemoteNodeId` | `require-auth-config.test.ts` |
| 删除响应返回 `wasActive` | `nodes.test.ts` |

未覆盖：WS ping 超时与 1 MiB 转发背压只有源码检查支撑，没有自动化用例（需要可控的慢速/挂起对端）。双实例实机验收与浏览器验收仍未执行。

## 上游 main 探针文件导致的 CI 失败（2026-12-08）

推送 `cba26fad` 后 PR #109 的检查失败于 `tests/unit/lib/__probe2-review.test.ts`（`ENOENT /tmp/pmux-review-probe/out2.txt`）。核查确认该文件来自上游 `origin/main`：基线提交 `64e4a633` 中的版本会向 `/tmp/pmux-review-probe/` 写文件，上游 `84a373c7` 已将其改写为正常测试（同文件名）。本分支自身未包含该文件，检查失败与本次改动无关。

处理：合并最新 `origin/main` 到分支（合并提交 `111dab9b`，无冲突）。合并后的 `__probe2-review.test.ts` 不含 `/tmp` 写入。

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0 |
| `pnpm lint` | 通过；仅 Browserslist 数据过期提示 |
| `pnpm vitest run`（全量，合并后） | 通过：`Test Files 279 passed | 1 skipped (280)`，`Tests 2845 passed | 15 skipped (2860)`，退出码 0 |
| CI（PR #109，`111dab9b`） | 通过：`check` 2m0s，PR 状态 `CLEAN` / `SUCCESS` |

## 第八轮全量深度审查修复复验（2026-12-08）

对 PR #109 全部 127 个改动文件逐一审核并直接修复（详情见 [build.md](./build.md)）。

| 检查 | 结果 |
| --- | --- |
| `pnpm tsc --noEmit` | 通过，退出码 0，无输出 |
| `pnpm exec eslint <全部 37 个改动源码与测试文件>` | 通过，退出码 0，0 error / 0 warning（仅 Browserslist 数据过期提示） |
| `pnpm exec vitest run`（远程节点、配置水合、布局加载共 16 个测试文件） | 通过：`Test Files 16 passed (16)`，`Tests 123 passed (123)` |
| `pnpm exec vitest run`（移动端受影响 2 个测试文件） | 通过：`Test Files 2 passed (2)`，`Tests 27 passed (27)` |
| `pnpm build` | 通过：Next.js 生产构建（24/24 页面）、post-build 与 `tsup` 打包 `dist/server.js`（1.57 MB）全部成功 |
| `git ls-files --error-unmatch`（规格与证据文件） | 通过，全部已由 Git 跟踪 |

本轮新增的自动化覆盖：

| 行为 | 测试 |
| --- | --- |
| 双斜杠、尾斜杠与编码路径穿越（`%2e%2e`、`%2f`）不绕过本机专属隔离与 `/api/config` 投影 | `remote-node-protocol.test.ts`、`remote-node-proxy.test.ts` |
| 上游响应的 `Connection` 命名头剥离与 >64 KiB 非认证 `403` 流式透传（不截断） | `remote-node-proxy.test.ts` |
| 非 `/api/sync` WebSocket 帧不做 config 改写；正常 `1000` 关闭不注入 `node-closed` | `remote-node-proxy-ws.test.ts` |
| 远程 SSR 首屏（`remote: true, localBase: true`）完整水合 A 本机配置（`zh-CN`、`hasAuthPassword`、通知设置）、不泄露 A 自定义 CSS 且不以 A 时钟阻断 B 后续同步 | `remote-node-page.test.ts` |
| `invalidateRemoteNodeOverview` 清理缓存并阻止旧 in-flight 回填 | `remote-node-overview.test.ts` |
| `chmod(0o600)` 先于 `rename` 执行；`PATCH` 非字符串 token 报 `NODE_INVALID_TOKEN`；注册表不可读写接口返回 `503` | `remote-nodes.test.ts`、`nodes.test.ts` |
| 历史非法 header token 在发起 `fetch` 前即映射 `NODE_BAD_RESPONSE` | `remote-node-client.test.ts` |
| 次要页面清理已确认失效的 `pmux-node` Cookie，注册表不可读时保留 Cookie | `require-auth-config.test.ts` |

未执行：本轮未重新运行双实例实机验收与浏览器手工验收；其余项均为自动化测试与生产构建通过。
