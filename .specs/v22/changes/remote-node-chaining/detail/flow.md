# 流程与故障处理

## 前置条件

1. B 已启动，且 `networkAccess` 允许 A 的来源地址（Tailscale/LAN/公网）；B 的 `~/.purplemux/port` 或监听端口可达。
2. B 与 A 使用支持串联的版本；B 的 WebSocket 握手已接受 `x-pmux-token`。
3. 用户在 B 上取得 `~/.purplemux/cli-token`（或从 B 的设置页复制）。

## 添加节点

```text
用户 → A 设置 → 远程节点 → 新增
  输入：名称 / Base URL / B 的 CLI token
  A 校验 URL 与 token 格式
  A 写 remote-nodes.json（0600）并更新 globalThis 缓存
  A 返回不含 token 的节点对象
```

测试连接：

```text
A → GET {B}/api/health               未认证，判断可达与版本
A → GET {B}/api/nodes/peer-info      带 x-pmux-token，判断认证与协议版本
A 汇总：ok / latency / version / apiVersion / hostname / error
```

- 可达但 `peer-info` 为 401 → `NODE_AUTH_FAILED`。
- 可达但缺少 `peer-info` 或 `apiVersion` 不是 1 → `NODE_INCOMPATIBLE`。
- 连接超时 → `NODE_TIMEOUT`；DNS/拒绝连接 → `NODE_UNREACHABLE`。

## 切换到远程节点

```text
侧边栏点击 B 的某工作区
  → 客户端把目标 workspaceId 写入 sessionStorage('active-ws')
  → POST /api/nodes/select { nodeId: 'node_b' }   （本机端点）
  → A 校验节点存在，并调用 B 的 peer-info 复查协议版本
  → 版本不兼容或 peer-info 响应畸形：返回 NODE_INCOMPATIBLE / NODE_BAD_RESPONSE，保持原选择
  → 版本兼容或暂时不可达：设置 HttpOnly Cookie pmux-node=node_b
  → BroadcastChannel 通知同源其他标签
  → window.location.reload()
  → GET / 携带 pmux-node=node_b
  → A 的 getServerSideProps 校验 A 会话
  → A 以 token 请求 B 的 /api/workspace、/api/config、
     /api/quick-prompts、/api/sidebar-items
  → 用 A 的本机 locale 加载翻译目录（界面语言不跟随 B）
  → initialConfig 以 A 的本机配置为底，只覆盖 B 的外观字段
  → 返回 initialWorkspace / initialConfig / activeNode
  → 浏览器按 active-ws 选中目标工作区
```

`active-ws` 与目标工作区不匹配时，回退到 B 的 `activeWorkspaceId`，再回退到 B 的第一个工作区。

## 远程运行期数据流

```text
浏览器 ──同源 /api/* ──► A 自定义服务器
                          │ 读取 pmux-node
                          │ 校验 A session
                          │ 注入 B token
                          ▼
                       B /api/*
                          │
                          ▼
                    B 的工作区/tmux/会话磁盘

浏览器 ──/api/terminal ──► A 校验 session ──► A↔B WebSocket 隧道 ──► B tmux
浏览器 ──/api/timeline ──► 同上
浏览器 ──/api/status   ──► 同上
浏览器 ──/api/sync     ──► 同上
```

- A 的页面、静态资源、登录与节点管理始终由 A 提供。
- B 的工作区变更通过 B 的 `/api/sync` 推送到 A 的页面；页面用现有逻辑刷新。
- B 的配置同步（代理的 `/api/config` 与 `/api/sync` 配置消息）只更新外观类设置；界面语言始终取 A 的本机配置。
- 远程模式下切换语言 → `PATCH /api/config/locale`（本机端点，不代理）→ 写入 A 的 `config.json` → 当前页面立即切换。
- 远程内创建的工作区、Tab、布局、会话均写入 B；A 的磁盘不被修改。

## 聚合概览刷新

```text
A 的页面每 5 秒（可见）/ 15 秒（隐藏）
  → GET /api/nodes/overview（本机端点）
  → A 读本机工作区与 StatusManager
  → A 并行请求每个远程节点的 /api/nodes/self-overview（成功与失败均缓存 6 秒，同一节点并发共享一次请求，1.5 秒超时）
  → 返回 local + nodes[]
  → 侧边栏渲染各节点工作区与运行/等待计数
```

- 节点离线时保留节点条目，标记离线并展示错误码；不保留伪造的工作区。
- 概览请求不因活动节点为远程而转发到 B。

## 返回本机

```text
用户点击“返回本机”
  → POST /api/nodes/select { nodeId: null }（本机端点）
  → A 清除 pmux-node Cookie
  → BroadcastChannel 通知其他标签
  → window.location.reload()
  → SSR 按本机数据返回
  → sessionStorage('active-ws') 指向 A 的工作区
```

A 的 `activeWorkspaceId` 未被远程操作改写，返回后恢复原有活动工作区。

## 故障处理

| 场景 | 行为 |
| --- | --- |
| B 完全离线 | 切换/加载失败 → 显示节点离线页；提供“重试”和“返回本机”；A 其他页面仍可用 |
| B 地址错误/端口不通 | `NODE_UNREACHABLE`；提示检查地址、端口与 B 的 `networkAccess` |
| B 的来源地址不允许 | B 的访问过滤器返回 text/plain 403 → `NODE_ACCESS_DENIED`；提示检查 B 的 `networkAccess`，不误报 token |
| token 错误/已轮换 | `NODE_AUTH_FAILED`；提示更新节点 token；不登出 A |
| 版本不兼容 | `NODE_INCOMPATIBLE`；阻止切换并提示升级 B |
| peer-info 响应畸形 | `NODE_INCOMPATIBLE` / `NODE_BAD_RESPONSE`；阻止切换，避免绕过版本门禁 |
| HTTPS 证书无效 | 连接失败并提示使用有效证书或 Tailscale HTTPS；不提供跳过校验 |
| B 在初始化中途宕机 | SSR 返回 `remoteError` 与空工作区；不展示 A 的工作区 |
| 活动节点被删除 | 删除接口已清理 Cookie，并在响应中返回 `wasActive`；删除页面以该字段（而非客户端 Store）为准广播 `{nodeId: null}` 后立即重载回到本机并提示，其他标签收到广播后同样立即回到本机，不再等待下一次活动节点查询 |
| 注册表暂时不可读 | 无法确认节点是否存在：保留 Cookie 并按本机渲染；读取恢复后继续使用原节点，不清理选择 |
| 多标签并发切换 | `BroadcastChannel('pmux-node')` 广播目标节点；其他标签若不同则重载；已相同则忽略，避免循环。活动节点查询尚未返回的标签不能比较 Store 值（此时仍为 null），广播先暂存、查询返回后再判定，避免加载中的远程标签吞掉“返回本机”广播后继续读写 B 的数据 |
| 浏览器刷新/重连 | 终端、时间线沿用现有重连策略；Cookie 保持活动节点 |

## 版本演进

- `NODE_API_VERSION` 为首要兼容判断；缺少对等端点视为不兼容。
- 应用版本不同但协议版本相同：允许连接，界面提示建议同版本。
- 后续增加能力时递增协议版本，并在 A 端保留旧版本的只读/降级路径；首版只支持版本 1。
