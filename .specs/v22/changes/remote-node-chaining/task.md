# 实施进度

> 本文件只记录本需求进度。当前阶段：实现完成，自动化检查与双实例实机验收通过；浏览器 UI 验收尚未执行。

- [x] 定位现有认证、终端/时间线 WebSocket、工作区与状态数据流，确认代理层位置。
- [x] 确认产品取向：远程节点聚合、A 主动连 B、复用 CLI token、首版终端 + 会话。
- [x] 编写[规格](./spec.md)、[接口契约](./detail/api.md)、[流程](./detail/flow.md)、[界面约定](./detail/ui.md)。
- [x] 实现节点注册与协议常量，补充单元测试。
- [x] 实现 HTTP/WebSocket 代理与路由判定，补充单元测试。
- [x] 实现节点 CRUD、切换、概览、对等端点与测试连接接口。
- [x] 改造首页服务端初始数据，加入活动节点与故障恢复。
- [x] 实现设置页、侧边栏聚合、顶栏徽标、移动端与本机能力隔离。
- [x] 补齐 11 个语言文案。
- [x] 双实例实机验收（2026-12-06，dev-computer 作为 B）：节点注册、测试连接、代理读写、概览聚合、错误映射、SSR 远程首页、终端 WebSocket；25/25 项通过，见 [result/verify.md](./result/verify.md)。
- [ ] 浏览器 UI 验收：侧边栏聚合与跳转、多标签一致性、本机能力隐藏、终端 xterm 交互与重连。
- [x] 更新 `docs/DATA-DIR.md` 并新增远程节点使用说明。

## 实际改动入口

| 区域 | 文件 | 状态 |
| --- | --- | --- |
| 协议/类型 | 新增 `src/lib/remote-node-protocol.ts` | 新增 |
| 节点存储 | 新增 `src/lib/remote-nodes.ts`（`globalThis.__ptRemoteNodes` + `__ptRemoteNodesLock`） | 新增 |
| 服务器客户端 | 新增 `src/lib/remote-node-client.ts` | 新增 |
| 代理 | 新增 `src/lib/remote-node-proxy.ts` | 新增 |
| 概览聚合 | 新增 `src/lib/remote-node-overview.ts` | 新增 |
| Cookie 辅助 | 新增 `src/lib/remote-node-cookie.ts` | 新增 |
| 远程首屏数据 | 新增 `src/lib/remote-node-page.ts` | 新增 |
| 自定义服务器 | `server.ts`：HTTP 路由、A 会话校验、WS 隧道与 token 认证 | 修改 |
| 节点接口 | 新增 `src/pages/api/nodes/index.ts`、`[nodeId].ts`、`[nodeId]/test.ts`、`select.ts`、`active.ts`、`overview.ts`、`self-overview.ts`、`peer-info.ts`、`local-token.ts` | 新增 |
| 健康检查 | `src/pages/api/health.ts` 增加 `apiVersion` | 修改 |
| 首页 SSR | `src/pages/index.tsx`（按活动节点加载初始数据） | 修改 |
| 客户端状态 | 新增 `src/hooks/use-remote-nodes.ts`、`use-remote-node-store.ts`、`use-pending-workspace.ts` | 新增 |
| 设置界面 | 新增 `src/components/features/settings/remote-nodes-settings.tsx`，接入 `settings-dialog.tsx` | 新增/修改 |
| 侧边栏/顶栏 | `src/components/layout/sidebar-nodes.tsx`、`remote-node-badge.tsx`；修改 `sidebar.tsx`、`app-header.tsx`、移动导航 | 新增/修改 |
| 故障恢复页 | 新增 `src/components/features/remote-nodes/remote-node-offline.tsx` | 新增 |
| 文案 | `messages/*/remoteNodes.json`（11 个语言）+ `settings.json` 的 `tabs.remoteNodes` | 新增/修改 |
| 测试 | `tests/unit/lib/remote-node-{protocol,nodes,client,overview,proxy,proxy-ws}.test.ts`、`tests/unit/api/nodes.test.ts` | 新增 |
| 文档 | `docs/DATA-DIR.md`、新增 `docs/REMOTE-NODES.md` | 修改/新增 |

## 实现要点

- 代理只在 `pmux-node` Cookie 指向已注册节点时生效；A 的会话校验先于转发，未登录请求返回 `401`。
- 本机专属路径（认证、节点管理、消息、manifest、健康检查、安装、浏览器存储、应用更新、推送、Tailscale、CLI、hook、statusline）永不代理。
- 响应头剥离 `Set-Cookie`；请求不携带 A 的 Cookie；B 的 `401/403` 映射为 `502 NODE_AUTH_FAILED`。
- WebSocket 代理在连上 B 之前缓存客户端消息（终端在 `onopen` 立即发送的 attach 不会丢失）；关闭码 1005 归一为 1000，1004/1006/1015 等保留码归一为 1011。
- 切换节点 = 设置 Cookie + 整页重载；多标签通过 `BroadcastChannel` 对齐。
- 本机专属能力（应用更新、网络访问范围、编辑器、Tailscale）在远程模式下隐藏；推送与节点管理仍属本机。

## 已知限制（首版）

- 同一浏览器同一时刻只有一个活动节点；不做两个节点内容区并排。
- 不做 B 主动连 A、多跳串联、独立配对 token。
- 远程后台 Web Push 不转交；应用内状态与提醒可用。
- 远程节点的自签名 HTTPS 不支持。
- 客户端与服务端需同版本或协议兼容；B 必须升级到支持 WS token 握手的版本。
- 浏览器 UI 验收（侧边栏跳转、多标签一致性、本机能力隐藏、终端 xterm 交互与重连）尚未执行；代理、SSR 与终端协议层已通过双实例实机验收。

## 验证记录

见 [result/verify.md](./result/verify.md)。
