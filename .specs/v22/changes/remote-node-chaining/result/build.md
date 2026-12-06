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

## 未完成项

- 浏览器 UI 验收（侧边栏聚合与跳转、多标签一致性、本机能力隐藏、xterm 终端交互与重连）尚未执行；双实例 API/SSR/WS 实机验收已于 2026-12-06 完成（dev-computer 作为 B）。
- 完整验收脚本见 [result/e2e-dual-instance.mjs](./e2e-dual-instance.mjs)，需两个运行中的实例与真实 token，未纳入 `pnpm test`。
- 概览聚合的本地计数依赖 `globalThis.__ptStatusManager` 共享实例，跨模块图已满足，但未做专门的回归测试。
