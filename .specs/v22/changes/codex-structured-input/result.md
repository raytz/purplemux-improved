# 研究与验证记录

2026-12-08，使用 Codex CLI 0.174.0、隔离的临时 `CODEX_HOME`、虚构 API key 和测试文本；没有向用户已有会话发送内容。虽然设置了不可连接的本机模型地址，后续 TUI 输出显示 WebSocket 仍尝试连接 OpenAI 并收到认证错误。未使用用户凭据；后续运行须事先禁用外网，不能依赖该环境变量保证隔离。

- `codex queue` 返回队列项 ID 不等于用户消息已进入运行中的对话。对运行中的 `--no-daemon` TUI 投递后，在 8 秒观察期内无消息，队列项仍在隔离数据库中。
- TUI 和 `codex queue --remote` 连接相同独立本地 app-server 时，入队（包括 `--resume`）后 10 秒内也未自动进入 TUI。
- 对同一服务调用实验性 `thread/queue/start` 返回 turn ID，随后该标记出现在 TUI。此测试仅验证消息开始投递，未验证模型响应、权限、附件或 hook。
- 此次测试产生的原生 `event_msg.item_completed` 用户消息包含 `client_id`，其值与队列项的 `clientUserMessageId` 对应。另一次隔离测试对同一会话以相同 `clientUserMessageId` 连续调用两次 `thread/queue/add`，得到两个不同队列项 ID，第二项仍留在队列；该字段不能作为接口幂等保证。重连后匹配仍待验证。
- 对运行在独立嵌入进程的 TUI，从另一个 app-server 调用 `thread/queue/start` 返回 `resume the thread before starting a queued message`。不得以恢复同一会话的另一个实例作为已验证方案。
- `--remote` 恢复时直接传入 `--dangerously-bypass-approvals-and-sandbox` 报 `Permission overrides are not supported when resuming a remote task`。当前启动器为配置覆盖显式启用 `--no-daemon`，不能只替换启动参数并假定兼容。
- 将测试 hook 作为 app-server 配置传入时，TUI 先出现 hook 信任提示；在隔离环境明确选择信任后，结构化启动的回合触发该测试 hook。权限、完整生命周期和现有用户 hook 合并仍未验证。
- 后续使用 `unshare --user --map-root-user --net` 隔离网络，重复验证共享服务、hook 和队列启动，消息出现在 TUI 且测试 hook 执行；模型请求因网络不可达而失败。恢复已有只读会话时，即使 app-server 配置 `sandbox_mode="danger-full-access"`，从同一服务读取的会话仍返回 `readOnly`。另一隔离试验中，对已经运行的会话以 `thread/resume` 显式传入 `sandbox: "danger-full-access"` 后仍返回 `readOnly`。这些测试不能推断所有配置的优先级，但足以说明不能仅通过 app-server 启动配置或对运行中会话重复 resume 保证与现有权限参数等价。
- 隔离验证对正在运行的测试会话调用 `thread/settings/update` 设置 `sandboxPolicy: { type: "dangerFullAccess" }` 和 `approvalPolicy: "never"`，随后读取返回 `dangerFullAccess`、`never`，结构化队列启动后消息出现在 TUI，测试 hook 执行。该验证仅在虚构账户、无外网的临时会话中进行；首次启动、用户手动更改、配置来源及重连保持仍须验证。
- 这些实验仅是结构化能力调研；本需求尚未实现、尚未部署，生产行为未变。

文档检查：`git ls-files --error-unmatch` 检查本需求三个文件；依赖规格路径均存在；`git diff --check` 通过。本轮未改应用源码，未运行应用类型检查、ESLint 或构建。新规格文件在索引中仅标记 intent-to-add，内容未暂存。
