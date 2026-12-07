---
page: transcript-task-notifications
title: Claude 会话中的后台任务通知
status: DETAILED
depends_on:
  - ../../../v8/features/session-parser/spec.md
  - ../../../v12/features/stats-data-api/spec.md
  - ../../../v20/features/timeline-history/spec.md
  - ../task-notification-recovery/spec.md
---

# Claude 会话中的后台任务通知

## 用户原始需求

Claude Code 终端会用卡片展示 Monitor 事件，Web 会话却把 `<task-notification>` 的原始 XML 显示成用户气泡。修复展示及轮次计数，兼容已有后台任务完成卡片，核实提交对话、日报、通知中心与 Codex 链路。

## 产品决策与边界

- 细化会话解析基线的用户文本规则。对完整通知块逐块解析，按块的出现顺序保留已知事件。只剥离无法识别的协议块；块外的用户正文和附件继续使用原有消息格式。
- `task-id`、`summary`、`event` 齐全且无状态时，以中性信息图标展示摘要和可换行的事件正文。即使同一任务连续投递，也逐条显示。
- 含 `task-id`、`summary`、`status` 时沿用现有状态、摘要、可展开的 `result` 和用量字段。已有客户端缓存的状态条目继续可读。
- 按轮分页仅以真实用户输入为边界。会话摘要也只采集块外的用户文字。
- 转录条目沿用时间线 ID。显示、重读、实时追加均不触发提醒或写入通知中心。通知中心沿用来源会话与发生次数构成的去重标识。
- 日报继续从原始 JSONL 统计，提交对话继续过滤协议。Codex 走独立解析器；本机样本的子代理通知位于 `response_item.message`，该类型已跳过。

## 验收标准

1. 从 Claude JSONL 初次读取或增量追加 Monitor 记录，时间线均展示摘要与事件正文，无 XML 用户气泡、失败图标或成功状态。
2. 状态通知仍可展开和收起结果，用量与状态呈现沿用原行为。一个输入含多个通知时，各块独立处理，未知块不影响其后的已知块。
3. 只有通知的记录不产生用户消息、会话摘要或新的分页边界；含用户输入的混合记录保留该输入。未知完整通知的字段不进入气泡、摘要或提交对话。当独立记录以任务通知开始且缺失闭合标签时，仍按协议记录跳过。正文内单独提及标签名称时保留原文。
4. 提交对话、日报、通知中心与 Codex 行为经代码与回归验证。真实样本与任务描述有差异时记录证据。
5. 运行相关 Vitest、完整 TypeScript 检查和 ESLint，记录界面验证范围及实际结果。

## 同族信封补充需求

用户用真实解析器复现了五种同源泄漏，要求按本机 CLI 或转录证据扩展兜底过滤，同时核实后台通知对用户消息计数的影响。

本机 `~/.local/share/claude/versions/2.1.334` 的内嵌 JS 定义了 `ype=[..._pt,Mm,MS,_N,...Spt,Iee,...]`。展开 `_pt`、`Spt` 并解析同一模块的常量绑定，得到以下 35 个精确标签名。

| CLI 词表来源 | 标签 |
| --- | --- |
| `_pt` | `bash-input`、`bash-stdout`、`bash-stderr`、`bash-exit-code`、`local-command-stdout`、`local-command-stderr`、`local-command-caveat` |
| 命令字段 | `command-name`、`command-message`、`command-args` |
| `Spt` | `task-notification`、`agent-message`、`teammate-message`、`cross-session-message`、`remote-review`、`slack-ping`、`slack-tag-message`、`tick`、`fetched-web-content`、`untrusted-widget-state`、`coordinator-relay`、`artifact-type-instructions`、`cowritten-artifact-html`、`artifact-file-content`、`artifact-origin-notes`、`artifact-stored-declaration` |
| `Iee` 和 `ype` 直接成员 | `channel`、`system-reminder`、`system_reminder`、`function_results`、`tool_use_error`、`sandbox_violations`、`persisted-output`、`total_tokens`、`user-prompt-submit-hook` |

转录侧交叉验证了其中的 `teammate-message` 和 `task-notification` 等标签，宿主类型与计数见[实施记录](./result/build.md)。按此词表过滤用户文本中的完整成对块。任务通知先尝试生成时间线条目；其自闭合和独立截断形态沿用第一轮规则。其他标签的孤立开标签、自闭合字样及词表外 XML 保留，但由 Claude Code 注入的指令标记除外（见第 12 条）。子代理组缺少工具描述时，从已解析的用户正文提取标题。

6. 五种探针输入分别验证气泡、摘要与轮次；同时覆盖带属性、块外文字、正文提及标签名、未知 XML，以及两种已类型化通知与兜底块相邻的情况。同名开闭标签按嵌套配对，正文中的孤立名称即使出现在同名完整块之前也须保留。围栏代码块中的完整成对块按成对块消费（围栏标记保留、块内容移除），此为已知边界。
7. 用真实转录复核 14 条任务通知，预期 5 条事件、9 条状态、0 用户气泡、0 原始摘要。检查真实队友消息的嵌套条目与分组标题。
8. 细化统计基线中 Claude 用户消息的计数。只有信封、无正文或附件的记录贡献 0 条；含真实正文、附件或可显示命令的记录沿用原计数，既有工具结果等非信封记录也沿用原口径。会话、项目及总览的消息数一致，保留活动时间、会话数和 token。旧磁盘总览缓存按新口径从现存 JSONL 重建；结构不完整或版本不符的缓存文件同样按重建处理，不得使统计接口报错。日报与会话头部的用户消息数沿用同一信封判定，避免同一会话在不同界面出现不同计数。
9. 按条数读取尾部和前一页时，若边界落在同一 JSONL 行生成的多个条目之间，整行进入该页。跨页读取应与完整读取一致，读取分块落在多字节字符内部时游标仍指向实际行首。
10. 闭合标签允许 `>` 前的空白。通知的形态由通知自身的字段决定，事件和结果内引用的状态标签保留为正文。截断通知后紧接完整通知时恢复解析；块前有正文时，仅在开标签后有通知字段的情况下丢弃截断部分。
11. 系统提醒和队友消息直接包裹单个任务通知时，保留该通知卡片。信封内除该通知外还有正文或多个通知时，整段按信封内容处理，不生成卡片。信封内引用的示例、命令输出与未知通知的字段继续作为信封内容处理。命令与正文并存时保留两者，`/exit` 与正文并存时保留退出条目及真实输入轮次。
    主转录 `3d403f09-46b0-4aec-af42-d89f7703f57f.jsonl` 的一条 `user` 命令含独立行 `<skill-format>true</skill-format>`。仅在命令记录内剥离该标记，普通用户正文沿用原规则。
12. 词表外但真实转录中出现的信封指令标记同样不得以原始 XML 呈现。`artifact-content-authored-by-others` 是 Claude Code 注入给模型的自闭合指令标记（CLI 字符串表中与 `cowritten-artifact-html` 相邻），压缩摘要的 `user` 记录以它开头。它与 `task-notification` 一样须被消费；其余标签的自闭合字样仍按用户正文保留。取证范围为本机 95 个转录文件中 user 文本的首个开标签，词表外仅此一项。

## 命令与通知解析的审查回归

13. 命令之后的每条记录独立解析。完整历史、按轮分页和增量追加均保留随后的真实输入或 Monitor 卡片，带协议标记的命令回显仍被过滤。
14. 同一条 `user` 记录可将命令名、参数和独立行 `skill-format` 放在不同文本块。时间线展示完整命令，摘要只采集真实正文，提交对话保留命令参数。一条记录含多个命令名时，各文本块保留各自的命令名与参数，不互相覆盖。单独的 `/exit` 产生退出条目，协议标记不形成气泡或分页边界。
15. Monitor 的 `event` 和完成通知的 `result` 内含同名嵌套标签时，保留整个字段的原始正文。只有通知的直接子字段可以决定卡片状态。
16. 正文后出现截断通知时，`result`、`usage`、用量子字段及其他已知通知字段与 `task-id` 一样标识截断部分。气泡、摘要和提交对话只保留块前正文，后续完整通知仍可恢复。

## PR #111 审查验收

17. 时间线完整读取、增量读取、按轮读取及提交对话都按出现顺序保留多个文本块的命令。每个命令采用自己的参数。仅当一条记录只含一次命令时，才可从其他块补取参数。重复的同名命令也分别处理。
18. 日报读取 Claude 字符串和文本块时先解析完整协议，再截取预览。长通知后的真实请求计入消息数并进入日报提示词；纯信封仍跳过，纯命令沿用命令名称摘要；信封内的 `result` 正文不得进入日报提示词，计数仍按第 8 条的信封判定。

见[实施进度](./task.md)、[实施记录](./result/build.md)和[验证记录](./result/verify.md)。
