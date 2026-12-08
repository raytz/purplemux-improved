# 实施进度

> 本文件只记录本需求进度。当前阶段：实现完成，八轮代码审查修复、自动化检查通过；双实例实机验收停留在第二轮结果，后续修复未实机复验；浏览器 UI 验收尚未执行。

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
- [x] 代码审查修复（2026-12-06）：节点文件读取失败不缓存且拒绝覆盖、离线首屏不伪造认证状态、切换前复查协议版本、概览失败结果缓存、测试连接区分本机 HTTP 错误、界面语言固定为 A 的本机 locale。
- [x] 第二轮代码审查修复（2026-12-06）：代理目标不被绝对形式请求行改写、响应流错误不崩溃、概览使用配置的节点名、注册表暂时不可读不清 Cookie、删除活动节点立即返回本机、运行期语言不被 B 覆盖且语言写入 A、旧版节点判定为不兼容、切换失败清理待打开工作区、节点表单改为 RHF + zod；39/39 实机检查通过。
- [x] 第四轮整体代码审查修复（2026-12-07）：补齐 `/api/codex/launch-args` 本机专属隔离、隐藏远程 Agent/System 写入设置、保留历史非法 token、按字节限制 WS close reason、识别活动节点查询完成前的远程配置投影、注册表不可读返回明确错误、允许合法 TAB token；自动化重点检查通过，全量测试本轮存在既有非相关超时/共享状态失败，详见 verify.md。
- [x] 第五轮深度审查修复（2026-12-07，13 项）：tmux 重置留在本机、远程不提供本机安装、元数据 IPv6 写法拦截、瞬时节点故障可重连、握手缓冲字节预算、写入失败提示与回滚、配置响应大小上限、写操作信封保留、preflight 对所有页面跳过、工具检查页使用本机 preflight、远程隐藏外部侧边栏项、概览按可见性刷新、`proxy-*` 头丢弃。
- [x] 第六轮审查修复（2026-12-08，14 项）：水合窗口内的广播暂存、删除活动节点广播、远程载荷豁免本机时间戳守卫、次要页面 SSR 外观投影、代理响应空闲超时 600 秒、概览缓存 6 秒与并发去重、首屏数据字段规范化、preflight 透出节点错误码、元数据 NAT64/IPv4 转换写法拦截、删除节点专用 toast、移除不可达的 localOnlyNotice 横幅与死键、本机专属 UI 首帧隔离（SSR prop 驱动）、关闭原因按归一化值判定重试、`Connection` 命名头丢弃。
- [x] 第七轮整体审查修复（2026-12-08，13 项确认 + 1 项不成立）：元数据主机尾点拦截、快捷键本机化、侧边栏项字段校验、WS ping 存活检测与 1 MiB 转发背压、次要页面外观请求 1.5 秒超时、远程载荷彼此排序、SSR 远程配置标记、切换去重要求 Store 已加载、删除以响应 `wasActive` 为准、`activeRemoteNodeId` 下发、非认证 JSON 403 透传、显式 null 外观字段生效。WS 握手探测一项判定不成立（与“节点不可达时允许切换以展示离线页”冲突，且 nginx 剥离 upgrade 时 WS 返回 400 而非 401）。
- [x] 第八轮全量深度审查修复（2026-12-08）：修复远程 SSR 首屏水合丢弃 A 本机配置（含 `locale`）与本机外观/时钟泄露、`canonicalizeApiPath` 阻断双斜杠/尾斜杠/编码穿越绕过本机专属隔离与 `/api/config` 投影、跨标签按页面绑定 `ssrNodeId` 同步并避免 `/login` 401 轮询、桌面顶栏补齐 `RemoteNodeBadge` 与“返回本机”、概览缓存增改删测即时失效、HTTP/WS 代理可靠性（`ETIMEDOUT`/HTTPS `secureConnect`/socket 定时清理/大 403 流式透传/响应 `Connection` 头剥离/仅 `/api/sync` 投影/客户端早关清理/干净关闭不注入 `node-closed`）、注册表原子 `0600` 与 `503` 存储错误处理、隐藏远程 Web Browser 标签与本机开机启动项、主题保存失败回滚与设置表单回车提交。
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
| 语言 | 新增 `src/lib/locales.ts`、`src/pages/api/config/locale.ts`；`use-config-store` 远程模式忽略 locale | 新增/修改 |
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
- 响应头剥离 `Set-Cookie`；请求不携带 A 的 Cookie；B 的 `401/403` 映射为 `502 NODE_AUTH_FAILED`，`text/plain 403` 映射为 `NODE_ACCESS_DENIED`，重定向映射为 `NODE_BAD_RESPONSE`，`304` 透传。
- WebSocket 代理在连上 B 之前缓存客户端消息（终端在 `onopen` 立即发送的 attach 不会丢失）；节点级失败用 `4001` + `node-*` 原因，B 自身的关闭码（含 `1011`）原样转发。
- 切换节点 = 设置 Cookie + 整页重载；切换前调用 `peer-info` 复查协议版本，不兼容时拒绝；多标签通过 `BroadcastChannel` 对齐。
- 界面语言固定为 A 的本机 locale（翻译目录与 `initialConfig.locale` 均取 A）；B 的配置只影响外观类设置。
- `remote-nodes.json` 非 `ENOENT` 读取失败不进入缓存，且恢复可读前拒绝写入，避免空列表覆盖已有节点与 token。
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
