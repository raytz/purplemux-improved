# 实施记录

## PR #111 审查修复

- `src/lib/session-parser.ts` 为每个带命令名的文本块生成一条命令，时间线和提交对话均使用这次解析的结果。只有整条记录仅出现一次命令时才补取其他块的参数，重复使用同一命令名也能区分每次调用。
- `src/lib/stats/daily-report-builder.ts` 使用共享解析器读取完整 Claude 文本，再截取 200 字符的日报预览。混合记录优先使用用户正文，纯命令记录使用命令名。协议与非文本块并存时仍可计数，协议内容不会进入预览。

## 一手证据

- Claude 样本 `~/.claude/projects/-home-home-workspace-purplemux/3d403f09-46b0-4aec-af42-d89f7703f57f.jsonl` 有 13 条顶层 `user` 字符串通知，每条各含一个协议块。第 701 行起可见只有 `task-id`、`summary`、`event` 的 Monitor 投递，正文含单行和多行事件。
- 任务文件用 `completed` 描述形态 B。回放得到 8 条 `completed`、1 条 `killed`（第 168 行）。解析继续接受原始状态值；有 `result` 的完成通知保留结果与用量，没有结果的状态通知仍只显示摘要。
- 检查时扫描了 `~/.codex/sessions/` 下的 82 份 JSONL，未发现用 `<task-notification>` 开头的 Codex 用户事件。在 `rollout-2026-10-31T10-13-42-01a18fbb-f72b-7652-a93e-fd2b8638e91b.jsonl` 第 395 行可见 Codex 自己的 `<subagent_notification>`。4 条此类通知都是 `response_item.message`，独立解析器 `processResponseItem` 跳过该类型，逐条回放均得到 0 个条目。

## 变更入口

- `src/lib/session-parser.ts` 的协议扫描器一次遍历同一文本中的各个块。在展示路径回调中解析每个通知，在分页、摘要与提交对话路径中只取用户文本。块内的命令标记也随通知消费。字符串和数组文本共用该规则。
- `src/types/timeline.ts` 为已有 `task-notification` 条目增加带 `event` 的类型分支。状态条目的载荷保留原状，各次投递仍以 `nanoid()` 生成独立的转录 ID。
- `src/components/features/timeline/task-notification-item.tsx` 的事件分支展示 Info 图标、摘要和事件正文，无需点击。状态分支沿用原按钮和结果详情，以 `aria-expanded` 反映展开状态。桌面和移动端共用组件。

## 消费链路

- `readClaudeTurn` 用于时间线初始化和历史分页。块外用户文字或有效命令才在字符串记录上开启新轮次。工作区待查看状态的 `readyForReviewAt` 由 `status-manager.ts` 在状态转换时写入；本次验证覆盖分页边界，不将其等同于工作区已读状态。
- `git-commit-conversation.ts` 使用 `readClaudeUserText` 并保留自己的协议前缀过滤。`stats/daily-report-builder.ts` 单独读取文件并检查原始 `message.content`，时间线剥离协议不会改变日报输入。
- 历史回放和实时追加只向时间线交付条目。通知中心和推送分别从状态快照构造 `taskNotificationId`，结合 `notificationOccurrence` 去重。转录组件没有发布或保存通知的调用。

## 同族信封取证

- 在本机 CLI `~/.local/share/claude/versions/2.1.334` 中按字节检索 `Spt=[qf,gZe,`，命中偏移 `341184917` 的内嵌 JS。读取该模块中的 `ype` 数组，递归展开 `_pt`、`Spt`，用模块内变量绑定还原成员。与源码词表逐项比较，35 项顺序和值全部相符。完整清单按数组来源列在[规格](../spec.md)。
- 递归读取 `~/.claude/projects/**/*.jsonl`，本次首次扫描计 68 个文件，JSON 解析错误 0。对 `message.content` 的字符串及数组文本块，按首个非空白开标签、顶层记录类型和内容类型计数，避免将工具输出引用的 XML 当作真实协议投递。

| 文本起始标签 | `user` 字符串 | `api-request-blob` 数组文本块 |
| --- | ---: | ---: |
| `task-notification` | 14 | 0 |
| `teammate-message` | 14 | 8 |
| `command-message` | 7 | 7 |
| `command-name` | 4 | 6 |
| `local-command-caveat` | 6 | 4 |
| `local-command-stdout` | 4 | 7 |
| `system-reminder` | 50 | 274 |

五种泄漏均用合成 `user` 记录在修改前复现。其中 14 条真实 `teammate-message` 是 `subagents/` 内的 `isSidechain: true` 记录。其余四种探针的依据来自 CLI 词表，本次扫描未观察到对应的 `user` 文本起始标签。

## 同族信封实施

- `session-parser.ts` 识别词表中的完整标签，并按名称配对。按开标签顺序处理最外层配对块，先交给通知回调提取 A/B，再拼接块外正文。孤立提及、属性中带 `>`、同名嵌套及同名自闭合字样不会截走后续正文。纯信封不产生会话摘要。子代理分组的默认标题取首条可见用户正文，分组内只有协议时沿用 `Sub-agent`。
- `stats/jsonl-parser.ts` 原先对每条 `type === 'user'` 增加消息数。`stats/stats-cache.ts` 独立计算总览中的日、小时和会话消息数，原先同样无条件计数。两个入口现在复用 `isProtocolOnlyUserMessage`，仅扣除扫描器实际消费了协议、且没有剩余正文、可显示命令或非文本块的记录。由于原有统计包括工具结果和空消息，本次保留这些旧口径。
- 会话和项目统计在下次读取 JSONL 时采用新口径；总览缓存版本从 3 升至 4，在下次读取时根据现存文件重建。原始 JSONL 保持原样。纯信封仍贡献会话活动时间，token 继续取自助手的 usage。

## Claude Code 审查后的修正

审查时的工作树只有 `isProtocolOnlyUserMessage` 定义，两条统计入口仍无条件计数，磁盘缓存仍是 v3。此前的同族信封实施记录与该快照有差异。本次在会话、项目及总览接入该判定，以 v4 缓存重读历史。

`session-parser.ts` 的尾页和历史页共用同一行边界，在原始字节上定位换行。通知字段逐个读取，事件正文中的 `<status>` 保留为正文。系统提醒和队友消息只在单个通知构成整个内部内容时交付该通知。截断任务可在后一条完整通知处恢复。命令附带的正文和退出条目按字符串、文本数组两种路径处理。

审查工具还建议剥离普通标签的自闭合写法、从截断任务直接生成卡片。这两项与规格已有约定冲突。本次保留普通自闭合字样，并且仅对完整任务通知生成卡片。

## 交付前修正（Claude Code 独立复验）

- 工作树内遗留 13 个未跟踪的临时探针 `tests/unit/lib/__probe_*_tmp.test.ts`，其中 5 个引用仓库外的 `/tmp/pmux-review/session-parser-old.ts`。它们使原地类型检查报出 4 个诊断、ESLint 报出 13 个错误，均与交付代码无关；此前的做法是绕开工作树、复制到干净目录再执行检查。删除探针后 `pnpm tsc --noEmit` 与 `pnpm lint` 在原地直接通过。
- `claude-protocol-message-stats.test.ts` 为隔离 `os.homedir()`（`PROJECTS_DIR` 在模块加载期求值）把 `import('@/lib/stats/jsonl-parser')` 放在用例体内，统计模块依赖图的加载成本计入单例 5 秒超时上限，14 个文件并行时该用例稳定失败（实测 5117ms）。改为显式 30 秒上限，与仓库既有的 `tests/unit/lib/worktree-tools.test.ts` 写法一致。实测冷缓存（`vitest --clearCache`）下 15 个文件 144 项通过、耗时 10.64s。
- 新增 `tests/unit/lib/transcript-notification-baseline.test.ts`，把验收标准 7 的"14 条通知基线"固化为可提交用例：5 条事件形态、8 条 `completed`、1 条 `killed`，断言全部类型化、ID 互不相同、无用户气泡、无会话摘要泄漏、不产生分页边界，并同时覆盖初次读取与增量追加。此前该验收项仅由一次性脚本执行，交付物中无法复现。

## 词表补齐（规格第 12 条）

以真实转录全量取证补齐信封词表，并修正一处仍然以原始 XML 呈现的用例。

- 取证：扫描 `~/.claude/projects/**/*.jsonl` 共 95 个文件，取每条 `user` 记录文本的首个开标签计数。词表内标签实际出现 74（`system-reminder`）、22（`task-notification`）、20（`teammate-message`）、8（`command-message`）、8（`local-command-caveat`）、4（`command-name`）、4（`local-command-stdout`）次；词表外仅 `artifact-content-authored-by-others` 1 次。
- 该标签是 Claude Code 注入给模型的指令标记，CLI 字符串表中它与已在词表内的 `cowritten-artifact-html` 相邻，且带有自闭合字面量 `<artifact-content-authored-by-others/>`。它出现在压缩摘要的 `user` 记录开头，此前未被词表覆盖，整段摘要因此以原始 XML 开头渲染成用户气泡。
- 实现：`PROTOCOL_TAGS` 增加 `artifact-content-authored-by-others`；自闭合形态的消费从"仅 `task-notification`"扩展为指令标记集合 `SELF_CLOSING_DIRECTIVES`，其余标签的自闭合字样仍按用户正文保留。
- 影响范围：压缩摘要仍是普通用户消息（仓库无压缩摘要的专门处理），仅移除其开头的指令标记。实测该摘要除标记外还被剥离 1 个完整的 `<system-reminder>` 块，属词表既定的成对块过滤行为。

## 独立复核的发现与处置

以多角度并行评审加逐条复核的方式复查本次差异，共产出 4 条发现。每条先在真实代码上复现，再对照规格判定，不直接采信评审结论。

| 发现 | 复核结果 | 处置 |
| --- | --- | --- |
| 系统提醒或队友消息信封内的任务通知被整体丢弃 | 复现属实：信封内除通知外还有正文，或信封内有多个通知时，既不生成卡片也不保留文本。基线版本用 `TASK_NOTIFICATION_RE` 全串匹配，会对这类内容生成卡片。但规格第 11 条只要求"直接包裹单个任务通知"时保留卡片，并要求信封内的示例、命令输出继续按信封内容处理；复扫 89 个转录文件共 90 个信封块，其中包含任务通知的为 0 例。 | 不改行为。第 11 条补写边界：信封内除该通知外还有正文或多个通知时按信封内容处理。 |
| 围栏代码块中的完整成对块被移除 | 复现属实：用户在代码块中粘贴 `<task-notification>` 样例时整段消失，且不生成卡片。规格第 6 条要求按词表消费完整成对块，只为"正文提及标签名"保留原文。复扫 89 个转录文件，仅 1 处围栏代码块含词表标签，且是本次会话自身产生的内容。 | 不改行为。第 6 条补写边界：围栏代码块中的完整成对块按成对块消费。 |
| 版本号匹配但结构不完整的总览缓存使统计接口持续报错 | 复现属实：写入 `{"version":4,"lastComputedDate":"..."}` 后 `getStatsCache()` 在 `Object.entries(cache.days)` 抛 `TypeError`，`/api/stats/overview` 与 `/api/stats/daily-report/list` 每次请求都 500。`readCache` 只校验版本号，而本次改动刚把磁盘格式升到第 4 版。 | 修复。`readCache` 增加 `days` 结构校验，结构不完整时按缺失缓存重建，不让异常冒泡。 |
| 日报与会话头部仍按旧口径统计信封记录 | 复现属实：日报用自己的两标签过滤，与第 8 条的 35 标签词表脱节；会话头部接口只按内容非空计数，同一会话在统计页与界面显示不同数字。日报的首条消息因此可能是原始信封 XML 并进入摘要提示词。 | 修复。日报的 Claude 分支与会话头部接口改用共享的 `isProtocolOnlyUserMessage`，与统计口径一致；Codex 分支维持原判定。 |

以上复核的取证均基于本机转录目录，该目录随会话创建与清理实时变化，本轮扫描时为 89 个 JSONL 文件，与第 12 条记录的 95 个文件属不同时刻的取样。

修复涉及的变更入口：

- `src/lib/stats/stats-cache.ts` 的 `readCache` 在版本号校验后追加 `days` 的结构校验。结构不完整的缓存文件返回 `null`，`getStatsCache` 走重建路径，不再让 `Object.entries(cache.days)` 的异常冒泡到接口层。
- `src/lib/stats/daily-report-builder.ts` 的 Claude 分支去掉 `<local-command-caveat>` / `<task-notification>` 的就地判断，改用 `isProtocolOnlyUserMessage(message)`。命令记录仍由 `command-name` 解析为 `[Command: …]`，Codex 分支未改动。
- `src/pages/api/timeline/message-counts.ts` 的 `isRealUserMessage` 在原有非空判断之外追加信封判定。数组内容中含工具结果或附件的记录不满足"纯信封"条件，仍按原口径计数。
- 回归用例：`tests/unit/lib/claude-protocol-message-stats.test.ts` 增加结构不完整缓存的重建场景；`tests/unit/lib/daily-report-protocol-count.test.ts` 新增日报计数场景；`tests/unit/api/message-counts.test.ts` 增加会话头部计数场景。
- 实测影响（2026-12-07 实测，文件集为 `collectJsonlFiles()` 返回的 13 个转录文件，即日报与统计实际读取的集合）：会话头部的用户消息数由 55 条降至 29 条，26 条纯信封记录不再计入；日报的用户消息数由 54 条降至 46 条，8 条纯信封记录不再计入；只统计 2026-12-07 当日时，日报由 10 条降至 8 条。会话头部与日报现在共用同一信封判定，纯信封在两处都不再计数。三者总数仍不相同：会话头部沿用既有口径排除仅含 `tool_result` 块的记录（这 13 个文件中共 560 条），统计侧的会话、项目与总览按规格第 8 条沿用原口径把这些记录计入用户消息数。
- 隔离 HOME 的用例必须动态导入：`stats/jsonl-parser.ts` 与 `stats/stats-cache.ts` 的 `PROJECTS_DIR`、`daily-report-builder.ts` 的 `CACHE_DIR` 都在模块加载期用 `os.homedir()` 求值。改成静态导入会让隔离失效，并把缓存写进真实 HOME。

## 命令与通知解析回归

- `src/lib/session-parser.ts` 移除了斜杠命令之后跳过下一条用户记录的状态。每条记录都按自身内容解析，带标记的本地命令回显由已有信封过滤处理。
- `readClaudeUserText` 在一条记录内收集各文本块的命令名和参数，再过滤命令标记。时间线、摘要、轮次、统计及 `src/lib/git-commit-conversation.ts` 使用同一套归集规则，各自选取所需的正文和命令。
- 通知字段复用成对标签的位置匹配，以外层字段的完整范围提取正文。截断识别覆盖结果、用量、输出文件、工具调用 ID 和备注等已知字段。

## 第二轮多角度评审的复核与处置

在独立复核之后又做了一轮多角度评审，产出 3 条发现。每条同样先在真实代码上复现，再对照规格判定。

| 发现 | 复核结果 | 处置 |
| --- | --- | --- |
| 一条记录含多个命令名时，各文本块都用最后出现的命令 | 复现属实：`readClaudeUserText` 只算出一个全局命令，各文本块的兜底都取该全局值。改造前 `git-commit-conversation.ts` 按文本块调用 `stripProtocolTags`，每块保留自己的命令，因此这是本次重构引入的回归。含两个命令块的记录在本机 90 个转录文件中为 0 例，影响面小但确实是回归。 | 修复。文本块有正文时用正文，否则用本块自己的命令名；参数仍可在另一文本块，单一命令名时沿用全局参数，多个命令名时各用本块参数。规格第 14 条补写该边界。 |
| 会话头部与统计页的用户消息数口径不一致 | 属实但不属于规则错误：会话头部沿用既有口径排除仅含 `tool_result` 块的记录，统计侧按规格第 8 条沿用原口径把这些记录计入用户消息数。规格第 8 条要求的是会话、项目与总览三者一致，这三者共用同一判定；日报与会话头部共用同一信封判定也已满足。此前实施记录把会话头部写成"与统计页口径一致"属于表述错误。 | 改表述，不改代码。实施记录与验证记录改为给出文件集与日期的具体数字，并说明两处口径的差异来源。 |
| 子代理分组丢弃全部 `task-notification` 条目 | 属实：`agent-group-item.tsx` 的分组只渲染工具调用、工具结果、助手消息和计划，两种通知形态都不渲染。该行为对既有的状态通知卡片同样存在，不是本次引入。取证显示主转录中的 `isSidechain` 用户记录为 0 条，3748 条侧链用户记录全部位于 `subagents/` 下的子转录，而子转录不参与分组，通知按顶层条目渲染。 | 记为已知边界，不改代码。当前语料不可达，补齐需要改动分组渲染组件并超出规格范围。 |
