# 实施记录

> 对应[规格](../spec.md)。记录本次实现的入口、关键取舍与未完成项。

## 交付范围

已实现：节点注册与凭据存储、活动节点路由、HTTP/WebSocket 代理、节点管理接口与对等端点、首页按活动节点加载初始数据、侧边栏聚合与节点切换、设置页节点管理、顶栏徽标、移动端节点区、离线页与恢复入口、本机专属能力隔离、11 个语言文案、单元测试与文档。

未实现（首版范围外或待验收）：A→B→C 多跳、B 主动连 A、反向隧道、独立配对 token、两个节点内容区并排渲染、远程 Web Push 转交。

## 新增文件

| 文件 | 职责 |
| --- | --- |
| `src/lib/remote-node-protocol.ts` | `NODE_API_VERSION`、错误码与状态映射、`pmux-node` Cookie 名、本机专属路径表、代理路径判定、URL/名称/token 校验、公开投影 |
| `src/lib/remote-nodes.ts` | `~/.purplemux/remote-nodes.json` 注册表；`globalThis.__ptRemoteNodes` 缓存 + `__ptRemoteNodesLock` 写锁；原子写入与 `0600` 权限 |
| `src/lib/remote-node-client.ts` | 出站 JSON 请求；401/403→`NODE_AUTH_FAILED`，3xx→`NODE_BAD_RESPONSE`，超时→`NODE_TIMEOUT`，传输失败→`NODE_UNREACHABLE`；peer 信息、测试连接、初始数据、概览读取 |
| `src/lib/remote-node-proxy.ts` | HTTP 代理（流式转发、请求/响应头过滤）与 WebSocket 代理（二进制/文本帧透明转发） |
| `src/lib/remote-node-overview.ts` | 本机与远程节点的只读概览聚合，远程侧 3 秒缓存、单节点失败不影响其他节点 |
| `src/lib/remote-node-cookie.ts` | `pmux-node` Cookie 的读取与构造（HttpOnly/SameSite=Lax/Secure） |
| `src/lib/remote-node-page.ts` | 远程模式下的服务端初始数据（工作区、配置、快速提示、侧边栏项）与失败回退 |
| `src/lib/locales.ts` | 支持的语言代码与校验（消息加载与语言端点共用） |
| `src/pages/api/config/locale.ts` | 本机语言持久化端点，远程模式下不参与代理 |
| `src/pages/api/nodes/index.ts` | 节点列表与新增 |
| `src/pages/api/nodes/[nodeId].ts` | 节点编辑与删除 |
| `src/pages/api/nodes/[nodeId]/test.ts` | 测试连接 |
| `src/pages/api/nodes/select.ts` | 设置/清除活动节点 Cookie |
| `src/pages/api/nodes/active.ts` | 读取活动节点 |
| `src/pages/api/nodes/overview.ts` | 聚合概览 |
| `src/pages/api/nodes/self-overview.ts` | 本机概览（供对等实例读取） |
| `src/pages/api/nodes/peer-info.ts` | 对等元信息（app/version/apiVersion/hostname） |
| `src/pages/api/nodes/local-token.ts` | 本机 CLI token 复制入口 |
| `src/hooks/use-remote-nodes.ts` | 概览/活动节点查询、切换、BroadcastChannel 同步、待打开工作区暂存 |
| `src/hooks/use-remote-node-store.ts` | 客户端活动节点状态（供徽标、能力隔离使用） |
| `src/hooks/use-pending-workspace.ts` | 切换节点后自动打开目标工作区 |
| `src/components/layout/sidebar-nodes.tsx` | 桌面/移动端节点区与折叠的工作区列表 |
| `src/components/layout/remote-node-badge.tsx` | 顶栏节点徽标与切换菜单 |
| `src/components/features/settings/remote-nodes-settings.tsx` | 设置页节点管理面板 |
| `src/components/features/remote-nodes/remote-node-offline.tsx` | 远程离线页（重试 / 返回本机） |
| `src/components/features/remote-nodes/remote-node-store-sync.tsx` | 客户端活动节点同步挂载点 |
| `messages/*/remoteNodes.json` | 11 个语言的新增文案 |
| `docs/REMOTE-NODES.md` | 远程节点使用说明 |

## 修改文件

| 文件 | 改动 |
| --- | --- |
| `server.ts` | WS 握手接受 `x-pmux-token`；HTTP 与 WS 在校验 A 会话后按 `pmux-node` Cookie 转发到活动节点；生产模式请求异常兜底 |
| `src/pages/api/health.ts` | 增加 `apiVersion` |
| `src/pages/index.tsx` | 服务端按活动节点加载初始数据；无效 Cookie 清理；远程失败时返回空工作区 + `remoteError` |
| `src/pages/_app.tsx` | 未改动（活动节点状态由 `remote-node-store-sync` 挂载） |
| `src/components/layout/sidebar.tsx` | 顶部插入节点区 |
| `src/components/layout/app-header.tsx` | 插入节点徽标 |
| `src/components/features/mobile/mobile-navigation-sheet.tsx` | 抽屉顶部插入节点区（44px 触控目标） |
| `src/components/features/workspace/settings-dialog.tsx` | 新增“远程节点”分区；远程模式隐藏编辑器/Tailscale/应用更新/网络访问范围 |
| `src/components/features/workspace/terminal-page.tsx`、`mobile-terminal-page.tsx` | 切换节点后应用待打开工作区 |
| `src/lib/message-namespaces.ts` | 新增 `remoteNodes` 命名空间 |
| `messages/*/settings.json` | 新增 `tabs.remoteNodes` |
| `docs/DATA-DIR.md` | 增加 `remote-nodes.json` 说明 |

## 关键取舍

1. **A 先校验自身会话再转发**：HTTP 代理分支最初遗漏了会话校验，会让任何持有 `pmux-node` Cookie 的人借 A 访问 B；实现中补上 `verifyRequestAuth`，未登录返回 `401` 且不触达 B。
2. **B 的 `Set-Cookie` 一律丢弃**，且转发时不携带 A 的 Cookie；B 的 `401/403` 映射为 `502 NODE_AUTH_FAILED`，避免浏览器误判为 A 会话过期而跳登录。
3. **切换节点采用整页重载**：避免两个节点的工作区/布局/Tab/SWR/WS 状态混写；多标签用 BroadcastChannel 对齐。
4. **概览只读**：远程节点不提供拖拽排序、改名、删除等写操作，避免跨节点语义不一致。
5. **WebSocket 先建客户端连接、再连上游**：A 先完成与浏览器的握手，终端在 `onopen` 立即发送 attach，此时到 B 的连接可能仍未建立，因此转发前缓存上游未就绪期间的客户端消息（上限 64 条）；关闭码 1005 归一为 1000，1004/1006/1015 等保留码归一为 1011。
6. **本机专属能力在远程模式隐藏**：应用更新、网络访问范围、编辑器、Tailscale 与 Electron 浏览器面板仍属本机；节点管理始终作用于本机注册表。

## 与验收标准的对应

| 编号 | 实现位置 | 自动化覆盖 |
| --- | --- | --- |
| RN-01 | `src/lib/remote-nodes.ts`、`src/pages/api/nodes/*` | `tests/unit/lib/remote-nodes.test.ts`、`tests/unit/api/nodes.test.ts` |
| RN-02 | `src/lib/remote-node-client.ts`、`/api/nodes/{id}/test` | `tests/unit/lib/remote-node-client.test.ts` |
| RN-03 | `server.ts`、`src/lib/remote-node-proxy.ts` | 双实例实机通过（见 [verify.md](./verify.md)） |
| RN-04 | WebSocket 代理透传 | `tests/unit/lib/remote-node-proxy-ws.test.ts`；双实例实机终端回显通过；浏览器 xterm 交互未验收 |
| RN-05 | 代理链路 + 远程首屏数据 | 双实例实机通过 |
| RN-06 | `src/components/layout/sidebar-nodes.tsx` | 未覆盖（需浏览器） |
| RN-07 | `src/lib/remote-node-page.ts`、`remote-node-offline.tsx` | SSR 数据与离线页渲染实机通过；首帧视觉未验收 |
| RN-08 | 错误码映射 | `tests/unit/lib/remote-node-client.test.ts`；双实例注入 401/不可达通过 |
| RN-09 | `src/lib/remote-node-proxy.ts` 头过滤 | `tests/unit/lib/remote-node-proxy.test.ts`（HTTP）、`remote-node-proxy-ws.test.ts`（WebSocket）；浏览器抓包未执行 |
| RN-10 | `BroadcastChannel` 同步 | 未覆盖（需浏览器多标签） |
| RN-11 | 设置页分区隐藏 + 顶栏/侧边栏 | 未覆盖（需浏览器） |
| RN-12 | 见 [verify.md](./verify.md) | 部分覆盖 |
| RN-13 | `src/lib/cli-token.ts`、`remote-node-protocol.ts`、`remote-nodes.ts`、`remote-node-proxy.ts` | `tests/unit/lib/cli-token.test.ts`、`remote-node-protocol.test.ts`、`remote-nodes.test.ts`、`remote-node-proxy.test.ts`；IPv6/子路径未做双实例复验 |

## 审查修复（2026-12-06）

代码审查后修复以下问题，行为条款同步到 [spec.md](../spec.md) 与 [detail](./../detail/)：

| 问题 | 修复 |
| --- | --- |
| `remote-nodes.json` 非 `ENOENT` 读取失败被缓存为空，下一次写入会用空列表覆盖已有节点与 token | `remote-nodes.ts` 失败结果不进入缓存；新增 `readWritableData`，文件恢复可读前拒绝写入 |
| 远程节点离线时首屏 `initialConfig` 为空，设置页显示“未设置密码” | 失败路径返回本机 locale 与 `hasAuthPassword: true`，不伪造无密码状态 |
| `POST /api/nodes/select` 未复查协议版本 | 设置 Cookie 前调用 `peer-info`；`NODE_INCOMPATIBLE` 返回 `502` 并保持原选择，不可达仍允许切换以展示离线页 |
| 远程首页语言跟随 B 的 locale，与 A 提供的其他页面不一致 | 翻译目录与 `initialConfig.locale` 固定取 A 的本机 locale；删除 `IPeerInitialData.locale` |
| 概览失败结果不缓存，离线节点每轮轮询都等待 1.5 秒 | 成功与失败结果都写入 3 秒缓存 |
| 测试连接把 A 侧 401/500 误报为节点异常 | 非 2xx 时按错误码提示，否则提示 `errors.httpStatus`（新增 11 个语言文案） |

回归测试：`tests/unit/lib/remote-node-page.test.ts` 新增；`remote-nodes`、`remote-node-overview`、`api/nodes` 补充失败读取、失败缓存与选择校验用例。

## 审查修复（第二轮，2026-12-06）

| 问题 | 修复 |
| --- | --- |
| 绝对形式请求行（`GET http://other/api/...`）会覆盖代理目标主机，WS 路径可把 B 的 token 发往任意地址 | HTTP/WS 共用 `resolveRemoteTarget`，只取 pathname/查询串拼到节点 `baseUrl`；新增绝对形式单测与双实例 WS 探针 |
| `proxyRes.pipe(res)` 没有 error 处理，B 中途断开可触发未捕获异常 | 改用 `pipeline`，记录告警并销毁浏览器侧响应；新增上游中断单测 |
| 远程概览优先采用 B 自报的 `name`，所有节点显示为 `Local` | 概览名称固定取 A 配置的节点名；新增单测与实机断言 |
| `remote-nodes.json` 暂时不可读与节点不存在无法区分，导致 Cookie 被清除 | 新增 `lookupRemoteNode` 返回 `readable`；首页 SSR 与 `/api/nodes/active` 仅在确认不存在时清理 Cookie |
| 删除活动节点后页面仍渲染 B 的数据，且无返回本机提示 | 删除活动节点后设置一次性提示标记并立即重载；确认框增加“将返回本机”提示；新增 11 个语言文案 |
| 运行期 B 的配置同步会把界面语言改成 B 的 locale；远程模式下切换语言会写入 B | `hydrate` 在远程模式忽略 `locale`；`setLocale` 改走本机专属 `/api/config/locale`，不参与代理 |
| 缺少 `peer-info` 的旧版实例（404）仍允许切换 | 404 映射为 `NODE_INCOMPATIBLE`；`select` 因此拒绝切换，测试连接同样报告不兼容 |
| 节点切换失败后遗留 sessionStorage 中的待打开工作区 | 失败路径清理 pending workspace；新增回归测试 |
| 节点表单用多个 `useState` 管理字段，违反项目表单约定 | 改为 `react-hook-form` + `zod`，本地校验名称、Base URL 与 token |

新增测试：`remote-node-locale`（远程模式不覆盖 locale、本机端点持久化）、`remote-node-selection`（失败清理 pending）、`api/config-locale`；代理、客户端、注册表与协议测试补充对应断言。

## 审查修复（第三轮，2026-12-07）

对照 PR #109 的 14 项 Important 反馈修复：

| 问题 | 修复 |
| --- | --- |
| 畸形 `x-pmux-token`（长度与期望值不同字节）使 `timingSafeEqual` 抛异常，整个服务器进程退出 | `verifyTokenValue` 先比较字节长度再做常量时间比较；新增 `tests/unit/lib/cli-token.test.ts` |
| `304 Not Modified` 被当作重定向映射为 `502` | 重定向判定排除 `304`，原样透传状态与空响应体 |
| A 部署在子路径（`basePath`）时 HTTP/WS 路径判定不剥离前缀，代理完全失效 | 复用 `stripBase` / `stripDeploymentBasePath`；代理目标仍拼到节点 `baseUrl` 根 |
| B 的来源地址访问过滤器也返回 `403`，被统一误报为 token 失效 | `text/plain 403` 映射为 `NODE_ACCESS_DENIED`，认证类 `403` 仍为 `NODE_AUTH_FAILED` |
| 并发读取注册表时旧快照覆盖新缓存，可能丢掉刚写入的节点 | 读取只在缓存仍是其起始快照时才发布（compare-and-set） |
| 远程首页仍执行本机 tmux/git preflight，阻塞远程页面 | `requireAuth({ skipPreflight })`，活动节点为远程时跳过本机 preflight |
| 远程模式下仍可打开认证页并轮换 B 的密码 | 设置页在远程模式隐藏 `auth` 与 `notification` 分区（本机专属） |
| IPv6 节点地址因 `URL.hostname` 保留方括号导致 `http.request` 失败 | `requestHostname` 去掉方括号再传给 `http.request` |
| 非 Latin-1 token 在构造 WS 握手头时同步抛错并可能退出进程 | token 校验限制为合法 header 字节；构造 `http.request` / `WebSocket` 时捕获异常并映射 `NODE_BAD_RESPONSE` |
| 所有节点级 WS 失败都以 `1011` 关闭，终端误判为 `session-not-found` 并自动重启会话 | A 侧节点失败统一用应用关闭码 `4001` 与 `node-*` 原因；B 自己的 `1011` 原样转发 |
| 握手期间待发缓冲超过 64 条时静默丢帧 | 超限时以 `4001 node-backpressure` 关闭并记录告警 |
| B 的 `claudeEnvironment` / `codexEnvironment` 随公开配置进入 A 的浏览器 | 首屏投影 + `/api/config` 响应投影 + `/api/sync` config 消息投影 + 客户端远程模式 hydrate 只应用外观字段 |
| `peer-info` 返回 200 但缺少或包含非法 `apiVersion` 时不兼容节点绕过版本门禁 | 映射为 `NODE_INCOMPATIBLE`；`select` 拒绝切换 |
| 通知开关在远程模式被代理到 B，但界面文案称仅本机 | 通知设置归入本机专属分区，远程模式隐藏 |

| `/api/codex/launch-args` 未列为本机专属，可能将 B 的 Codex 环境变量返回浏览器 | 加入精确本机路径；Codex 启动器仍在运行 B 的服务端读取该接口 |
| 远程 Agent/System 设置仍可读 A、写入 B，或改变 B 的本机配置 | 远程模式隐藏 Agent 分区，并隐藏 System 中会写入本机配置的资源开关与 tmux reset |
| 历史非法 token 被注册表读取时过滤并静默回退本机 | 保留节点及原始 token，出站 HTTP/WS 将其转换为 `NODE_BAD_RESPONSE` / `node-bad-response` |
| WS close reason 按字符而非字节截断，畸形 UTF-8 可能使 `close()` 抛异常 | 按 UTF-8 字节上限截断 |
| 运行期同步早于活动节点查询时可能覆盖 A 的 locale 与本机配置 | 对仅含远程投影字段的配置 payload 也识别为远程模式 |
| 注册表暂时不可读时节点列表显示为空 | `/api/nodes` 返回 `503`，设置页显示加载失败，不伪装为空列表 |
| 合法 HTTP token 的 TAB 字符被拒绝 | token 校验允许 TAB |

新增/更新测试：`cli-token`（畸形 token 不抛错）、`remote-node-protocol`（token 字符集）、`remote-node-client`（来源过滤与畸形 peer 信息）、`remote-node-proxy`（304、来源过滤、配置投影）、`remote-node-proxy-ws`（4001、sync 配置投影）、`remote-nodes`（并发读旧快照）、`remote-node-page`（不暴露 B 的认证状态）、`remote-node-locale`（远程 hydrate 保留本机 env/通知/编辑器/locale）。

顺带整理：代理复用 `base-path.ts` 的 `withoutBase`（并让它兼容 percent-encoded 前缀），删除协议模块里重复的 basePath 实现；代理请求结束移除 socket timeout 监听，避免 keep-alive 复用连接时监听器累积。

## 整体复审修复（2026-12-07）

独立整体审查又发现并修复 7 项边界问题：

- `/api/codex/launch-args` 加入本机专属路径，防止 B 的 `codexEnvironment` 返回浏览器。
- 远程模式隐藏 Agent 设置，以及 System 中会写配置的资源开关和 tmux reset，避免 A/B 配置互相覆盖。
- 历史非法 token 保留在注册表中，出站失败时报告节点错误，避免静默回退本机或删除节点。
- WS close reason 按 UTF-8 字节上限截断；合法 token 字符集补充 TAB。
- 配置同步在活动节点查询完成前，通过显式 `remote: true` 标记识别远程 payload，保护 A 的 locale 与本机设置。
- 注册表不可读时 `/api/nodes` 返回 503，而不是返回看似空列表。

重点测试覆盖：远程节点相关 10 个测试文件 63/63 用例通过；TypeScript、lint、build 均通过。

## 深度审查修复（2026-12-07）

`/code-review max` 提出的 13 项全部核对并处理：

| 问题 | 修复 |
| --- | --- |
| `/reset` 页把 tmux 重置代理到 B，销毁 B 上全部会话 | `/api/tmux/reset` 归为本机专属路径，只重置 A |
| 远程模式下安装提示会在 A 上安装 Agent | 远程模式不再提供本机安装，改为提示到远程节点安装（新增 11 个语言文案） |
| 元数据地址黑名单只比对字面量，IPv4 映射写法可绕过 | 解析 IPv6 字面量，拒绝映射写法与 AWS IPv6 元数据地址 |
| 所有 `4001` 关闭都不重连，瞬时故障无法恢复 | 区分传输故障与明确拒绝：前者走重连阶梯，后者停止重试 |
| 握手期缓冲只记条数不记字节 | 增加 8 MiB 字节预算，超限同样以 `node-backpressure` 关闭 |
| `saveConfig` 不检查响应状态，失败的远程写入被当作已保存 | 检查 `response.ok`，失败时提示并重新拉取权威配置 |
| `/api/config` 投影无大小上限，慢速大响应会耗尽内存 | 投影响应体上限 1 MiB，超限中止上游并返回 `NODE_BAD_RESPONSE` |
| `/api/config` 投影破坏了写操作的 `{ ok, config }` 信封 | 写操作保留信封，只投影嵌套的 `config` |
| 只有首页跳过 A 的 preflight，`/stats`、`/reports` 仍跳转工具检查页 | `requireAuth` 统一判断活动节点，所有页面跳过本机 preflight |
| 工具检查页读取被代理的 preflight，可能与页面互相重定向 | 新增本机专属 `/api/preflight/local-runtime`，工具检查页改用它 |
| 远程模式下外部网页侧边栏项仍可点击，内容区变空白 | 远程模式过滤外部侧边栏项 |
| 概览固定 15 秒刷新 | 按可见性刷新：可见 5 秒、隐藏 15 秒 |
| 只丢弃固定 hop-by-hop 列表，`proxy-*` 未全部移除 | 丢弃所有 `proxy-` 前缀头 |

新增测试：`terminal-node-close`（瞬时故障重连、token 被拒不重连）、`remote-node-protocol`（元数据 IPv6 写法、新增本机专属路径）、`remote-node-proxy`（写操作信封、proxy 头丢弃）。

## PR 审查第四轮修复（2026-12-08）

PR #109 上 2026-12-08 的复审提出 5 项 important 与 9 项 nit，全部核对并处理：

| 问题 | 修复 |
| --- | --- |
| 活动节点查询未返回时，标签收到“返回本机”广播会因 Store 仍为 null 而吞掉广播，继续渲染并写入 B | 广播先暂存，活动节点查询返回后再判定是否重载；Store 增加 `loaded` 标记 |
| 删除活动节点只刷新本标签，其他标签要等 30 秒轮询才知道 | 删除成功后广播 `{nodeId: null}`，其他标签立即回到本机 |
| hydrate 守卫把 B 的 `updatedAt` 与 A 的写入时间排序，B 时钟落后时外观永不生效 | 带 `remote: true` 标记的载荷豁免时间戳守卫，也不更新本机基线 |
| 次要 SSR 页面（stats/reports/webview 等）兜底配置仍是 A 的完整本机配置，硬刷新后外观回退 | `requireAuth` 兜底检测 `pmux-node` Cookie，存在活动节点时套用“本机为底 + B 外观覆盖”投影（新增 `buildRemoteSecondaryConfig` + `fetchPeerConfig`） |
| 代理响应空闲超时 120 秒，长报告/LLM 端点在远程模式独有地 504 | 空闲超时上限提高到 600 秒，注释说明本机模式没有响应上限 |
| 概览缓存 3 秒小于 5 秒轮询间隔，缓存永远不命中且并发请求重复打上游 | 缓存 6 秒，同一节点并发请求共享 in-flight Promise（`globalThis.__ptRemoteOverviewInflight`） |
| `fetchPeerInitialData` 只做浅校验就强转类型，畸形载荷在渲染期崩溃 | 按字段规范化：条目须有 `id`/`name`（非法丢弃）、`directories`/列表/`order` 规范化、`groups` 非数组直接 `NODE_BAD_RESPONSE`；`isRecord` 不再放行数组 |
| preflight 失败丢弃节点错误码，节点不可达被当成“本机工具缺失” | 读取响应中的 `code`，按错误码显示远程节点专用提示（新增 `nodePreflightFailedDescription` 文案） |
| 元数据黑名单可被 IPv4 转换（`::ffff:0:...`）与 NAT64（`64:ff9b::...`）写法绕过 | `mappedIPv4Address` 解码三种内嵌 IPv4 写法后再查黑名单 |
| 删除节点复用“Saved.” toast，易误读为保存成功 | 新增 `deleted` 文案（11 个语言），删除成功改用它 |
| NotificationTab 的 `localOnlyNotice` 横幅不可达，11 份语言键为死键 | 移除横幅与全部 `localOnlyNotice` 键；通知分区在远程模式下继续整体隐藏（规格 §7 允许隐藏） |
| 本机专属 UI 的隐藏依赖异步 Store 水合，远程首帧闪现 AppUpdate/Webview/外部项 | 新增 `use-remote-node-context`：`_app` 用页面 `remoteNode` prop 提供 SSR 值，`useIsRemoteModeStable` 首帧即正确；接入 PageShell、侧边栏与移动端导航（移动端补上外部项过滤） |
| 重试判定读原始 `event.reason` 而非归一化后的 `reason`，未知原因被当作永久故障 | 改为检查归一化值 |
| `Connection` 头点名的头部未剥离，非浏览器客户端可夹带头穿透代理 | `filterRequestHeaders` 解析 `Connection` 令牌并一并移除 |

测试配套：`remote-node-client`（首屏数据规范化与拒绝）、`remote-node-proxy`（`Connection` 命名头丢弃）、`remote-node-protocol`（NAT64/IPv4 转换写法）、`remote-node-overview`（并发去重）、`remote-node-page`（`buildRemoteSecondaryConfig`）、`require-auth-config`（次要页面远程投影、未知 Cookie 回退本机）、`remote-node-locale`（落后时钟的远程载荷仍生效）；`mobile-workspace-expansion` 补 `use-remote-node-context` mock。

## 整体审查修复（2026-12-08）

`/code-review max` 提出 15 项，核对后修复 14 项；“切换/测试连接只验证 HTTP 可达，WS 被反代剥离时节点仍显示在线”一项判定不成立：规格 §5 明确节点不可达时允许切换以展示离线页，且 nginx 剥离 `Upgrade` 时握手返回 400（映射 `node-bad-response`，不重试）而非 401，不会误报为 token 失效。

| 问题 | 修复 |
| --- | --- |
| 元数据主机加尾点（`metadata.google.internal.`）绕过黑名单 | `isBlockedNodeHost` 比较前去掉末尾的点 |
| `/api/keybindings` 被代理，远程模式下改的是 B 的快捷键 | 归为本机专属路径 |
| 远程侧边栏项缺 `url` 时 `startsWith` 崩溃整个壳 | 规范化时要求字符串 `id`/`name`/`url`/`icon`，缺字段条目丢弃；快捷提示同样校验 `prompt` |
| 建立后的 WS 没有存活检测，挂起的远程进程让浏览器永远停在“已连接” | 每 30 秒 ping，一个周期无 pong 即以 `node-timeout` 关闭 |
| 转发帧不看 `bufferedAmount`，慢客户端把输出堆在 A 的内存里 | 任一侧缓冲超过 1 MiB 即以 `node-backpressure` 关闭（与本机服务器上限一致） |
| 次要页面的外观请求用 5 秒超时，离线节点拖住每次导航 | 超时降到 1.5 秒，失败回退本机外观 |
| 远程载荷彼此之间不排序，迟到的旧响应回退新的同步消息 | 远程载荷按节点时钟彼此排序，只豁免与本机写入时间的比较；回到本机时清空远程基线 |
| SSR 远程配置不带 `remote: true`，hydrate 用节点时钟播种本机基线 | SSR 投影改用 `markRemoteConfig` |
| `selectRemoteNode` 的去重在 Store 未加载时把“返回本机”当成空操作 | 只在 `loaded` 时去重 |
| 删除活动节点以客户端 Store 判定，查询未返回时不广播 | `DELETE` 响应返回 `wasActive`，客户端以它为准 |
| 只有首页声明 `remoteNode`，次要页面首帧闪现本机专属 UI | `requireAuth` 下发 `activeRemoteNodeId`，`_app` 以此提供 SSR 上下文 |
| 所有 JSON 403 都被改写成 `NODE_AUTH_FAILED`，转录权限等真实错误被掩盖 | 只有 `error` 为 `Unauthorized`/`Forbidden` 的 403 映射为认证失败，其余原样透传（HTTP 代理与 peer 客户端都改） |
| 显式 `null` 外观字段在运行期被当成“保持旧值”，与整页重载不一致 | 投影载荷按字段存在性取值：`null` 清空，缺省保持当前值 |

测试配套：`remote-node-protocol`（尾点、`/api/keybindings`）、`remote-node-proxy`（认证 403 与非认证 403 分流）、`remote-node-client`（同上，外加侧边栏项/快捷提示字段校验）、`remote-node-locale`（远程载荷彼此排序、显式 null 清空）、`remote-node-page`（SSR 标记与 1.5 秒超时）、`require-auth-config`（`activeRemoteNodeId`）、`nodes`（`wasActive`）。

过程中的返工：第一次把“字段存在”写成 `key in data`，投影载荷缺省的外观字段会把当前值清空成默认值；改为 `!== undefined` 判定后，缺省保持当前值、显式 null 清空。

## 全量深度审查修复（2026-12-08）

对 PR #109 全部 127 个改动文件逐一审核，发现并修复以下问题：

| 问题 | 修复 |
| --- | --- |
| 远程 SSR 首屏 `initialConfig` 带 `remote: true` 导致首次 `hydrate()` 丢弃 A 的全部本机字段（含 `locale`、`hasAuthPassword`、通知设置等），且 B 缺省的外观字段会继承 A 的主题/CSS 或将 A 的 `updatedAt` 写入远程时间戳守卫 | `remote-node-page.ts` 先用 `stripRemoteConfigFields` 剥离 A 的外观字段与 `updatedAt`，合并 B 外观并加 `localBase: true`；`use-config-store.ts` 对 `remote && localBase` 完整水合 A 本机字段并仅按 B 时钟建立远程基线，运行期仅 `remote: true` 仍保持隔离 |
| 双斜杠（`/api//nodes/local-token`、`/api//codex/launch-args`）、尾斜杠（`/api/config/`、`/api/keybindings/`）及编码路径穿越（`%2e%2e`、`%2f`）可绕过本机专属隔离或 `/api/config` 投影 | `remote-node-protocol.ts` 新增 `canonicalizeApiPath` 并接入 `isLocalOnlyApiPath`/`isRemoteProxyPath`/`isRemoteProxyWsPath` 与 `proxyRemoteHttp`/`proxyRemoteWebSocket`；`server.ts` 安全解析异常 `req.url` |
| 次要页面加载窗口内另一标签切换节点会导致 `GET /api/nodes/active` 与广播同时看到新值而不重载；休眠标签错过广播后焦点复检也不会重载；`/login` 未登录仍每 30 秒轮询 `/api/nodes/active` | `_app.tsx` 区分未认证页面（`undefined`）与已认证页面（`string \| null`）；`useRemoteNodeSync` 绑定页面 `ssrNodeId`，广播或查询返回不一致立即重载，未认证页面跳过轮询 |
| 桌面顶栏（`ContentHeader`）完全缺少 `RemoteNodeBadge` 与“返回本机”按钮（此前仅挂在移动端 `AppHeader`） | `RemoteNodeBadge` 支持 `showBackButton`、离线文字状态与防连点，接入桌面 `ContentHeader` |
| 概览缓存（6 秒）在新增/编辑/删除/测试节点后从不失效，且设置页操作后不刷新 SWR | `remote-node-overview.ts` 导出 `invalidateRemoteNodeOverview`（防止旧 in-flight 回填），接入节点写接口与测试接口；设置页调用 SWR `mutate('/api/nodes/overview')` |
| HTTP 代理：`401` 仍缓冲响应体；>64 KiB 非认证 `403` 被截断并与原 `Content-Length` 冲突；响应侧未剥离 `Connection` 命名头与 `proxy-*`；`ETIMEDOUT` 被误判为 `NODE_UNREACHABLE`；HTTPS 未等 `secureConnect` 即放宽超时；复用 socket 未清理超时定时器；客户端上传流错误未销毁上游 | 逐项修复：`401` 立即排空返回；>64 KiB `403` 自动转流式透传；响应头对称剥离；识别 `ETIMEDOUT`；HTTPS 监听 `secureConnect`；`close` 时 `socket.setTimeout(0)`；`req.on('error')` 销毁 `proxyReq` |
| WebSocket 代理：所有 WS 路径均对文本帧做 `JSON.parse` 投影；客户端在握手完成前断开时对 `CONNECTING` 状态调用 `close()` 触发错误并可能泄漏 `pingTimer`；B 的正常 `1000` 关闭被强行注入 `'node-closed'`；`unexpected-response` 后未主动终止上游 | 仅 `/api/sync` 投影；`client.on('close')` 置 `closed = true` 并对未建立上游调用 `terminate()`；`remote.on('open')` 首行检查 `closed`；仅 `4001` 关闭回退 `'node-closed'`；发送加错误回调 |
| `remote-nodes.ts` 在 `rename` 之后才 `chmod(0o600)`；损坏备份未 `chmod(0o600)`；`PATCH` 传入非字符串 `token` 被静默忽略；注册表不可读时写接口抛出未捕获 500 | `rename` 前先 `chmod(tmp, 0o600)`，备份同设 `0600`；非字符串 `token` 抛 `NODE_INVALID_TOKEN`；新增 `RemoteNodeStorageError` 在节点写接口映射 `503` |
| `remote-node-client.ts` 对历史非法 header token 误报 `NODE_UNREACHABLE`、403 `Content-Type` 大小写敏感、首屏并发请求首个失败不中止其余请求 | 请求前校验 `normalizeNodeToken` 映射 `NODE_BAD_RESPONSE`；`toLowerCase()` 匹配 `text/plain`；共享 `AbortController` 在首个失败时中止兄弟请求 |
| 远程模式下 `NewTabPicker` 仍显示 Web Browser 面板、`SystemTab` 仍显示本机开机启动项、主题保存失败不提示也不回滚、多处组件用 `useIsRemoteMode()` 首帧闪现、侧边栏活动节点展开箭头无响应且缺滚动与离线文案、设置弹窗不支持回车提交、次要页面未清理已删除节点的失效 Cookie、`docs/DATA-DIR.md` 混入中文 | 全部修正：隐藏远程 Web Browser 与开机启动项；`saveAppTheme`/`use-terminal-theme` 失败提示并回滚；统一 `useIsRemoteModeStable`/`useActiveNodeIdStable`；修复 `SidebarNodes` 展开/滚动/离线文案/不兼容禁用；弹窗改 `<form>` 并校验 name/token；`requireAuth` 清理已确认失效的 Cookie；修正 `docs/DATA-DIR.md` |

## 未完成项

- 浏览器 UI 验收（侧边栏聚合与跳转、多标签一致性、本机能力隐藏、xterm 终端交互与重连）尚未执行；双实例 API/SSR/WS 实机验收已于 2026-12-06 完成（dev-computer 作为 B）。
- 完整验收脚本见 [result/e2e-dual-instance.mjs](./e2e-dual-instance.mjs)，需两个运行中的实例与真实 token，未纳入 `pnpm test`。
- 概览聚合的本地计数依赖 `globalThis.__ptStatusManager` 共享实例，跨模块图已满足，但未做专门的回归测试。
