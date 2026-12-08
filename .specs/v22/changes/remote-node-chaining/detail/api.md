# 接口与代理契约

## 数据文件

`~/.purplemux/remote-nodes.json`（`0600`，原子写入）：

```json
{
  "version": 1,
  "nodes": [
    {
      "id": "node_home",
      "name": "Home server",
      "baseUrl": "https://home.tailnet.ts.net:8022",
      "token": "<B 的 cli-token>",
      "createdAt": "2026-12-05T00:00:00.000Z",
      "updatedAt": "2026-12-05T00:00:00.000Z"
    }
  ],
  "updatedAt": "2026-12-05T00:00:00.000Z"
}
```

- `id`：`node_` + `nanoid`，`^node_[A-Za-z0-9_-]{8,32}$`。
- `baseUrl`：规范化为 origin，无尾斜杠、无子路径、无查询串/片段；IPv6 字面量保留 URL 的方括号形式，代理请求时去掉方括号再交给 `http.request`。
- `token`：去除首尾空白；1–512 字符；禁止控制字符与非法 HTTP header 字节，合法字符为 TAB、`\x20`–`\x7e`、`\x80`–`\xff`。
- 节点数上限 32。
- 读取失败或文件损坏时按空列表处理并记录告警，不覆盖原文件；损坏备份同样设置 `0600` 权限；成功写入前先写临时文件并设置 `0600`，再 `rename` 原子替换。
- 非 `ENOENT` 的读取失败不写入进程缓存，后续读取会重试；在文件恢复可读之前拒绝执行写入并返回 `503`，避免用空列表覆盖已有节点与 token。
- 读取与写入并发时，读取只在缓存仍是其开始读取时的对象时才发布结果，避免旧快照覆盖写入后的新缓存；写入在锁内完成并发布新快照。
- 读取失败时无法确认节点是否存在：调用方（首页 SSR、`/api/nodes/active`）保留 `pmux-node` Cookie、按本机渲染；仅当文件可读且确实找不到节点时才清理 Cookie。
- 全局锁与缓存使用 `globalThis.__ptRemoteNodesLock` / `__ptRemoteNodes`，确保自定义服务器与 Next API 路由共享同一份状态（见 `CLAUDE.md` 第 18 条）。

公开投影（任何返回给浏览器的节点对象）：

```ts
interface IRemoteNodePublic {
  id: string;
  name: string;
  baseUrl: string;
  hasToken: true;
  createdAt: string;
  updatedAt: string;
}
```

不得包含 `token`。编辑时 token 字段可选；空字符串表示保持原值。

## 本机节点接口

| 方法 | 路径 | 请求 | 响应 | 说明 |
| --- | --- | --- | --- | --- |
| GET | `/api/nodes` | — | `{ nodes: IRemoteNodePublic[] }` | 列表；不返回 token |
| POST | `/api/nodes` | `{ name, baseUrl, token }` | `{ node: IRemoteNodePublic }` | 新增 |
| PATCH | `/api/nodes/[nodeId]` | `{ name?, baseUrl?, token? }` | `{ node: IRemoteNodePublic }` | 编辑；token 空则不变 |
| DELETE | `/api/nodes/[nodeId]` | — | `{ ok: true }` | 删除；若为活动节点则同时清理 Cookie |
| POST | `/api/nodes/[nodeId]/test` | — | `INodeTestResult` | 连通性、认证、版本测试 |
| POST | `/api/nodes/select` | `{ nodeId: string \| null }` | `{ ok: true, nodeId }` | 设置/清除活动节点 Cookie |
| GET | `/api/nodes/active` | — | `{ nodeId: string \| null, node: IRemoteNodePublic \| null }` | 读取 Cookie 对应节点 |
| GET | `/api/nodes/overview` | — | `INodesOverview` | 聚合本机与远程节点概览 |
| GET | `/api/nodes/local-token` | — | `{ token: string }` | 复制本机 token；`no-store` |

以上路径全部是“本机专属”，即使活动节点为远程也不代理。

界面语言属于宿主实例 A。远程模式下客户端通过以下本机端点持久化语言，避免把语言写入 B：

| 方法 | 路径 | 请求 | 响应 | 说明 |
| --- | --- | --- | --- | --- |
| PATCH | `/api/config/locale` | `{ locale: string }` | `{ ok: true, locale }` | 校验语言代码后写入 A 的 `config.json`；不参与代理 |

```ts
interface INodeTestResult {
  ok: boolean;
  latencyMs: number;
  version?: string;
  apiVersion?: number;
  hostname?: string;
  error?: { code: TNodeErrorCode; message: string };
}

interface INodeSummary {
  id: string | null;          // null 表示本机
  name: string;
  hostname?: string;
  online: boolean;
  version?: string;
  apiVersion?: number;
  workspaces: { id: string; name: string; groupId?: string | null }[];
  groups: { id: string; name: string }[];
  counts: { busy: number; waiting: number };
  error?: { code: TNodeErrorCode; message: string };
}

interface INodesOverview {
  local: INodeSummary;
  nodes: INodeSummary[];
}
```

概览约束：

- `local` 直接读本机工作区与 `StatusManager`，不发起 HTTP。
- 远程节点并行请求 `GET {baseUrl}/api/nodes/self-overview`，单节点超时 1500ms，失败不影响其他节点。
- 服务端缓存远程概览 6 秒（不低于客户端 5 秒轮询间隔），成功与失败结果都进入缓存；同一节点的并发请求共享一次上游调用，不重复发起；节点新增、编辑、删除、测试连接时立即失效对应缓存。
- 客户端页面可见时每 5 秒刷新，隐藏时每 15 秒；失败保留节点但标记离线。

## 对等节点接口（B 提供）

以下端点由每个实例提供，且始终作用于该实例本机：

| 方法 | 路径 | 认证 | 响应 |
| --- | --- | --- | --- |
| GET | `/api/nodes/peer-info` | `x-pmux-token` 或 A 会话 | `{ app, version, apiVersion, hostname }` |
| GET | `/api/nodes/self-overview` | `x-pmux-token` 或 A 会话 | `INodeSummary`（`id: null`） |

- `/api/health` 增加 `apiVersion` 字段，保持未认证、轻量；`peer-info` 用于认证校验与版本判断。
- 旧版实例对 `/api/nodes/peer-info` 返回 404 时映射为 `NODE_INCOMPATIBLE`，`POST /api/nodes/select` 因此拒绝切换；返回 200 但字段缺失或 `apiVersion` 非法时同样视为不兼容，不能绕过版本门禁。
- 远程概览的 `name` 使用 A 配置的节点名称；B 的 `self-overview` 固定返回 `Local`，不得覆盖用户命名。
- 串联协议版本常量 `NODE_API_VERSION = 1`，由 `src/lib/remote-node-protocol.ts` 共享。
- 协议版本不等于 1 时，A 阻止切换并提示升级 B。
- `POST /api/nodes/select` 在设置 Cookie 前重新调用 `peer-info` 校验版本：`NODE_INCOMPATIBLE` 或 `NODE_BAD_RESPONSE` 返回 502 且保持原选择；不可达、超时等其他错误不阻止切换，以便展示离线页。

远程首屏配置投影：

- 以 A 的本机公开配置（剥离外观字段与 `updatedAt`）为底（`toPublicConfig`，不含 `authPassword` / `authSecret`），再覆盖 B 的外观字段：`appTheme`、`terminalTheme`、`customCSS`、`regionTypography`、`fontSize`、`lineHeight`、`lineHeightCustom`、`terminalKeyBar`，使 B 未设置的外观字段使用默认值而不继承 A 的自定义外观，也不把 A 的时钟写入远程时间戳守卫。
- `locale`、`hasAuthPassword`、通知开关、编辑器、Agent 环境变量等保持 A 的本机值；B 的 `claudeEnvironment` / `codexEnvironment` 不得进入 A 的浏览器。
- 运行期代理的 `/api/config` 响应与 `/api/sync` 中的 `config` 消息同样只返回上述外观字段，并带 `remote: true` 标记（仅 `/api/sync` WebSocket 帧参与投影）；客户端 hydrate 对仅带 `remote: true` 的运行期配置只应用外观字段，不能因同步消息覆盖 A 的本机配置；SSR 首屏配置同时带 `remote: true` 与 `localBase: true`，用于完整水合 A 的本机字段并应用 B 的外观与时间戳基线。带 `remote: true` 标记的载荷不参与本机时间戳守卫（B 的时钟与 A 独立，不能按 `updatedAt` 排序丢弃）。
- 次要 SSR 页面（统计、报表、webview、工具检查等）没有各自的处理器提供远程配置时，`requireAuth` 的兜底逻辑同样检测 `pmux-node` Cookie 并套用“本机配置为底 + B 外观覆盖”的投影，避免硬刷新次要页面时外观回退到 A。该外观请求超时 1.5 秒，离线节点不得拖住页面导航。
- SSR 下发的远程配置带 `remote: true` 标记，hydrate 在活动节点查询返回前就按远程处理，且不把节点时钟写入本机时间戳基线。
- `requireAuth` 给不自带 `remoteNode` 的页面下发 `activeRemoteNodeId`（`pmux-node` Cookie 为 HttpOnly，客户端读不到），首帧的本机专属 UI 隐藏以此为准。
- 离线回退同样使用 A 的本机公开配置，不伪造远程认证状态。

远程首屏数据校验：

- A 对 B 返回的首屏数据按字段规范化（`fetchPeerInitialData`）：`workspaces`/`groups` 必须是数组且条目含合法 `id`/`name`（非法条目丢弃、`directories` 规范化为字符串数组）、`activeWorkspaceId` 必须是字符串或 null、`sidebarWidth` 非法时取默认值，`quick-prompts` / `sidebar-items` 的列表与 `order` 规范化为数组；侧边栏项必须含字符串 `id`/`name`/`url`/`icon`，快捷提示必须含字符串 `id`/`name`/`prompt`，缺字段的条目丢弃。结构非法时抛出 `NODE_BAD_RESPONSE`，不让畸形载荷在渲染期崩溃。

## 代理路径判定

```ts
const REMOTE_PROXY_WS = new Set([
  '/api/terminal',
  '/api/timeline',
  '/api/sync',
  '/api/status',
]);

const LOCAL_ONLY_PREFIXES = [
  '/api/auth/',
  '/api/nodes/',          // 含所有子路径
  '/api/messages',
  '/api/manifest',
  '/api/health',
  '/api/push/',
  '/api/app-update',
  '/api/tailscale/',
  '/api/cli/',
  '/api/install',
  '/api/codex/launch-args',
  '/api/browser-storage',
  '/api/status/hook',
  '/api/status/statusline',
];
```

- `/api/config/locale`、`/api/tmux/reset`、`/api/preflight/local-runtime`、`/api/keybindings` 为精确匹配，不参与代理。
- `/api/keybindings` 是本机 UI 配置（与浏览器存储、locale 同类）；远程模式下快捷键的读取与修改必须落在 A，不能改写 B 的 `keybindings.json`。
- `/api/codex/launch-args` 只由运行 Codex 的实例自身在回环地址上调用，其响应含该实例的 `codexEnvironment`，必须留在本机。
- `/api/tmux/reset` 只重置 A 自身的 tmux，不能转发到 B（否则会销毁 B 上全部会话）。
- `/api/preflight/local-runtime` 是 `/api/preflight/runtime` 的本机版本：工具检查页诊断的是提供该页的实例，而 Agent 启动前的检查仍走被代理的 `/api/preflight/runtime`（Agent 实际运行在 B 上）。

- `/api/nodes` 使用精确匹配或 `'/api/nodes/'` 前缀，避免误伤 `/api/nodesomething`。
- 其余 `/api/*` 在活动节点为远程时全部代理，包括工作区、布局、终端、时间线、状态、同步、上传、会话文件、Git、统计、配置、快捷提示、侧边栏项、会话标签、输入队列、系统资源、Agent 检查与计划任务。
- 页面请求、`/_next/*`、静态资源、`/login`、`/tools-required` 始终由 A 提供。
- WebSocket 仅代理上表四个路径；`/api/install` 与其握手保持本机。
- A 部署在子路径时，HTTP 与 WebSocket 判定先剥离部署 `basePath`（如 `/purplemux`）再匹配上述路径；代理目标仍拼到节点 `baseUrl` 的应用根路径。

## HTTP 代理契约

请求：

- 目标：`{baseUrl}/api/...`，保留查询串。目标由节点 `baseUrl` 与请求的 pathname/查询串拼接；绝对形式请求行只取路径，不得覆盖目标主机。
- 方法、请求体原样转发，流式传输，不在代理层整体缓冲。
- 规范化请求路径（折叠重复斜杠、去尾斜杠、拒绝编码分隔符与点段）并确认仍满足可代理规则（`isRemoteProxyPath`），拒绝路径穿越与通过双斜杠/尾斜杠绕过本机专属隔离或 `/api/config` 投影。
- 响应流使用带错误回调的管道转发；B 中途断开时销毁浏览器侧响应并记录告警，不让流错误成为未捕获异常；客户端上传流异常时同步销毁上游请求。
- 删除：`host`、`cookie`、`x-pmux-token`、`connection`、`upgrade`、`keep-alive`、`transfer-encoding`、`te`、`trailer`、`proxy-*`；`Connection` 头中点名的头部（如 `Connection: keep-alive, X-Trace` 中的 `X-Trace`）同样按逐跳头移除（请求与响应双向一致）。
- 设置：`x-pmux-token: <node.token>`；保留 `accept`、`content-type`、`content-length`、`range`、`if-none-match`、`if-modified-since`、`x-pmux-session`。
- 连接超时 5 秒（HTTPS 等到 TLS `secureConnect` 完成后再切换至响应空闲超时，包含 `ETIMEDOUT` 均映射为 `NODE_TIMEOUT`）；响应阶段空闲超时 600 秒（统计日报、LLM 摘要等端点在完成前不输出字节，本机模式没有响应上限，过短的空闲超时会让远程模式独有地失败），请求结束后清理复用 socket 定时器；上传不受整体限制，但连接建立仍受 5 秒限制。

响应：

- 透传状态码、`content-type`、`content-length`、`cache-control`、`etag`、`last-modified`、`content-disposition`、`accept-ranges`、`content-range`。
- 必须丢弃 `set-cookie`、`connection`、`keep-alive`、`transfer-encoding`、`te`、`trailer` 与 `www-authenticate`。
- `301/302/303/307/308` 不转发给浏览器（否则可能绕开 A 直达 B），映射为 `NODE_BAD_RESPONSE`；`304` 正常透传。
- `401` 与认证类 JSON `403`（响应体 `error` 为 `Unauthorized`/`Forbidden`，或 `code` 为 `NODE_AUTH_FAILED`）映射为 A 生成的 `502` 与 `NODE_AUTH_FAILED`，避免客户端跳转登录。B 的非认证 JSON `403`（如 `transcript-access-denied`、`Path not allowed`、`Cross-site request denied`）保持原状态码与消息原样透传，不误报为 token 失效。
- B 的来源地址访问过滤器返回 `text/plain 403` 时映射为 `NODE_ACCESS_DENIED`，提示检查 B 的 `networkAccess`，不误报 token 失效。
- 其他 B 响应原样透传，便于现有错误处理。
- `/api/config` 的响应必须投影：`GET` 保留外观字段并加 `remote: true`；写操作保留 `{ ok, config }` 信封，只投影其中的 `config`。投影后的响应体上限 1 MiB，超限即中止上游并返回 `NODE_BAD_RESPONSE`。
- 注册表中历史遗留的非法 header token 在创建 `http.request` 时被捕获并返回 `NODE_BAD_RESPONSE`，不得抛出未捕获异常。

## WebSocket 代理契约

握手顺序：

1. A 校验自身 session cookie；失败返回 `401`。
2. A 解析活动节点；无节点则走本机原逻辑。
3. A 以 `x-pmux-token` 连接 `ws(s)://{host}/api/{terminal|timeline|sync|status}{query}`。
4. 连接成功后，按 WebSocket 协议在浏览器与 B 之间双向转发帧。
5. 任一侧关闭时，将关闭码与原因转发给另一侧；A 自身产生的异常关闭使用应用关闭码 `4001` 与简短原因。
6. B 连接失败、token 无效或来源地址被拒绝时，以 `4001` 关闭客户端，原因包含 `node-unreachable` / `node-auth-failed` / `node-access-denied` / `node-timeout` / `node-incompatible` / `node-bad-response`。
7. B 自己的 `1011`（会话不存在）原样转发，A 不用 `1011` 表示节点级失败，避免终端误判并自动重启会话。

细节：

- 保留原查询串（`session`、`clientId`、`flowControl`、`cols`、`rows` 等）。
- 二进制与文本帧透明转发；不解析终端协议。
- A↔B 关闭 `perMessageDeflate`，避免双重压缩与内存放大。
- 依赖终端应用层 ACK 流控；不在代理层改写消息。
- 上游握手期间缓存客户端消息，上限 64 条且累计不超过 8 MiB；超出时以 `node-backpressure` 关闭客户端并记录告警，不静默丢弃。
- 建立后双向转发都检查对端 `bufferedAmount`，超过 1 MiB（与本机终端/同步/时间线/状态服务器的背压上限一致）即以 `node-backpressure` 关闭，避免慢客户端把整段输出堆在 A 的内存里。
- 建立后每 30 秒向上游发 ping，一个周期内没有 pong 即以 `node-timeout` 关闭；挂起的远程进程或暂停的虚拟机不能让浏览器侧永远停在“已连接”。
- 客户端对 `4001` 的处理区分传输故障与明确拒绝：`node-unreachable` / `node-timeout` / `node-closed` / `node-backpressure` / `node-error` 走既有重连阶梯，`node-auth-failed` / `node-access-denied` / `node-bad-response` 不重试。
- 注册表中历史遗留的非法 header token 在构造上游 WebSocket 时被捕获，以 `node-bad-response` 结束，不得导致进程退出。

## 错误码

| 代码 | HTTP | 语义 |
| --- | --- | --- |
| `NODE_NOT_FOUND` | 404 | 节点不存在 |
| `NODE_INVALID_URL` | 400 | URL 非 http(s)、含凭据/查询/子路径 |
| `NODE_INVALID_NAME` | 400 | 节点名称为空、过长或含控制字符 |
| `NODE_INVALID_TOKEN` | 400 | token 为空、含控制字符或超长 |
| `NODE_LIMIT_REACHED` | 409 | 节点数量达到上限（32） |
| `NODE_UNREACHABLE` | 502 | DNS/连接失败 |
| `NODE_TIMEOUT` | 504 | 连接或响应超时 |
| `NODE_AUTH_FAILED` | 502 | B 返回 401 或认证类 JSON 403，或 WebSocket 认证失败 |
| `NODE_ACCESS_DENIED` | 502 | B 的来源地址访问过滤器返回 text/plain 403 |
| `NODE_INCOMPATIBLE` | 502 | 协议版本不支持或缺少串联端点 |
| `NODE_BAD_RESPONSE` | 502 | 非预期响应（重定向、非 JSON 的 peer 响应等） |

A 生成的错误统一返回：

```json
{ "error": "human readable message", "code": "NODE_UNREACHABLE" }
```

日志记录节点 ID、路径、状态码与耗时；不得记录 token、Cookie 或完整请求头。

## 安全约束

- 节点 URL 由已登录管理员配置；仍拒绝 `file:`、`data:`、`ftp:` 等协议与 URL 内嵌凭据。
- 拒绝云元数据地址：`169.254.169.254`、`metadata.google.internal`、AWS IPv6 元数据地址 `fd00:ec2::254`，以及内嵌同一 IPv4 地址的写法——IPv4 映射（`[::ffff:169.254.169.254]`、`[::ffff:a9fe:a9fe]`）、IPv4 转换（`[::ffff:0:169.254.169.254]`）与 NAT64（`[64:ff9b::169.254.169.254]`、`[64:ff9b::a9fe:a9fe]`）。比较前去掉主机名末尾的点（`metadata.google.internal.` 与 `169.254.169.254.` 同样拒绝）。其余局域网/回环地址允许，便于同机多实例调试。
- HTTPS 默认校验证书；首版不提供跳过校验开关。
- `pmux-node` Cookie 不应被客户端 JavaScript 读取；客户端通过 `/api/nodes/active` 获取状态。
- 本机 token 复制接口设置 `Cache-Control: no-store`，不写入日志。
