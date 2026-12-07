# 验证记录

## PR #111 审查回归

- 修复前执行 `pnpm exec vitest run tests/unit/lib/{session-parser-claude,git-commit-conversation,daily-report-protocol-count}.test.ts`，65 项通过，4 项失败。两个时间线用例丢失第一条命令，提交对话把第二次 `/model` 的参数复制给第一次调用，日报提示词缺少通知后的请求。修复后同一组 69 项全部通过。
- 验收 17 覆盖完整历史、增量和按轮读取，以及提交对话。`/model` 后接 `/compact auto` 或 `/model auto` 均逐条保留。单命令的跨块参数用例继续通过。
- 验收 18 检查传给 `callAgentText` 的实际提示词。长通知后的字符串请求和另一条记录的数组请求均可见，命令摘要保留 `[Command: model]`，提示词无原始通知及内部结果。
- 扩大回归范围后，时间线、分页、统计、日报、通知、提交对话和会话头部计数共 18 个文件、171 项通过。`pnpm exec tsc --noEmit --incremental false`、`pnpm lint` 和 `git diff --check HEAD` 均通过。本轮未运行生产构建或浏览器验证。

验证日期为 2026-12-07。工作树复用了主工作区的 `node_modules`，两者的 `pnpm-lock.yaml` 逐字节相同。

| 验收项 | 实际检查与结果 |
| --- | --- |
| Monitor、状态通知与多块输入 | `session-parser-claude.test.ts` 在全量和增量入口读取同一条混有 Monitor、未知块、完成通知及重复 Monitor 的记录。三条已知通知按顺序返回，各有独立 ID。完成记录保留结果、耗时和工具次数。 |
| 轮次与摘要 | `readClaudeTurn` 跨过 A、B、未知块，回到最近的真实用户输入，再用返回的字节游标读到前一轮。纯通知没有摘要，混合字符串和文本数组只保留块外正文。单独截断的通知、自闭合通知及正文中的标签名有回归覆盖。 |
| 真实 Claude 转录 | 把样本中 13 条顶层通知逐行交给 `parseJsonlContent`，得到 4 条事件、8 条 `completed` 和 1 条 `killed`，用户气泡数为 0。 |
| Web 卡片 | 在本机 Chromium 中加载由当前解析器和 `TaskNotificationItem` 组成的隔离页面。可见 Monitor 摘要及 `codex cliState: idle`，存在 Info 图标，无失败配色或 XML。点击完成按钮，`aria-expanded` 从 `false` 变为 `true`，出现结果和工具次数，再点击后收起。另有 jsdom 组件交互测试。此项覆盖实际组件，未走完整工作区连接流程或手机实机。 |
| 提交对话与日报 | `git-commit-conversation.test.ts` 验证 Monitor 和未知通知均不进入提交材料。日报另以隔离目录运行 `generateDailyReport`，输入 13 条样本通知和 1 条普通用户消息，模拟摘要服务收到 `msgs=1, tools=0`，首条消息为普通用户输入。 |
| 通知中心与 Codex | 通知中心、Service Worker、问题提醒与原生提醒测试通过。源码核对确认转录解析不写通知中心。4 条真实 Codex 子代理记录经 `parseCodexContent` 回放均未生成条目；Codex 解析与分页测试通过。 |

## 自动化检查

- `pnpm exec vitest run tests/unit/lib/{session-parser-claude,session-parser-codex,codex-jsonl-parser,timeline-turn-pagination,task-notification-item,git-commit-conversation,notification-center,notification-worker,question-notification,question-native-notification}.test.ts` 通过，109 项通过，0 项失败。
- `pnpm tsc --noEmit` 通过。
- `pnpm lint` 通过。Browserslist 提示本机兼容性数据库已过期。
- 本次按界面影响执行组件浏览器验证，未运行生产构建。

## 同族信封回归验证（2026-12-07）

| 验收项 | 本轮结果 |
| --- | --- |
| 五种泄漏与正文 | `session-parser-claude.test.ts` 对每个标签分别检查字符串、数组文本、历史轮次、初始摘要、带属性的信封和块外正文。相邻的 Monitor、完成通知仍逐条类型化。孤立标签名、同名嵌套、自闭合字样及普通 XML 有独立断言。 |
| 用户的 14 条基线 | 固定主转录 `3d403f09-46b0-4aec-af42-d89f7703f57f.jsonl` 的第 1–1282 行，从中提取 14 条真实通知。逐行通过 `parseJsonlContent`、`parseSessionFile` 和 `readClaudeTurn` 重放，得到 5 个事件、8 个 `completed`、1 个 `killed`。逐条核对摘要字段、事件、状态及结果；用户气泡、会话摘要泄漏和计入用户消息数均为 0。 |
| 追加记录 | 验证期间文件继续追加，因此对活动文件总数硬断言 14 的一次检查失败。固定第 1283–1443 行重放新增 3 条状态通知，均类型化，分别为 2 个 `failed`、1 个 `completed`；气泡和摘要泄漏仍为 0。 |
| 队友转录 | 14 条真实队友消息回放后，分组内均为 0 个用户气泡，分组标题均为 `Sub-agent`，会话摘要无泄漏。 |
| 统计与历史缓存 | `claude-protocol-message-stats.test.ts` 使用隔离目录和第 3 版旧缓存，从项目、会话、总览三个入口重读历史。纯信封计 0，混合正文、命令、附图消息、工具结果及原有空记录仍各计 1。历史日与小时合计均为 5，会话数、活动起止、时长和 token 一致。主转录截至第 1443 行有 145 条 `user` 记录，新口径计 125，扣除 17 条任务通知、2 条 `system-reminder`、1 条 `local-command-caveat`。 |

- 本轮执行 `pnpm exec vitest run tests/unit/lib/{session-parser-claude,session-parser-codex,codex-jsonl-parser,timeline-turn-pagination,task-notification-item,git-commit-conversation,notification-center,notification-worker,question-notification,question-native-notification,claude-protocol-message-stats}.test.ts`，118 项通过。另执行 `pnpm exec vitest run tests/unit/lib/{child-session-history,agent-session-history-stats,timeline-server-initial-delivery}.test.ts`，14 项通过，合计 132 项。
- `pnpm tsc --noEmit`、`pnpm lint` 均通过。
- 本轮改动集中于解析与统计；界面复用了第一轮组件，运行了组件及子会话历史交互测试。本轮未重新执行浏览器实机验证或生产构建。CLI 词表的取证范围为本机 2.1.334，其他版本及无真实样本的信封以合成测试和词表对照为依据。

## 审查修正验证（2026-12-07）

| 项目 | 本次实测 |
| --- | --- |
| 修复前复现 | 此前记录的 132 项用例在审查快照上为 131 通过、1 失败。会话消息数实际为 9，预期为 5。独立隔离样本含 1 条输入和 1 条队友信封，项目统计为 2，总览继续返回预设旧缓存值 7。 |
| 统计与缓存 | 带历史计数 9 的 v3 缓存经正常入口重建为 v4。会话、项目、日、小时和总览均为 5 条，时长仍为 9 秒，token 仍为 3。固定主转录前 1443 行的 145 条 `user` 记录中计入 125 条。 |
| 时间线 | 新回归覆盖带空白的结束标签、截断后恢复、通知直接包装与字段内示例、命令附带正文与退出，覆盖小文件和大于读取分块的多字节文本。按条读取尾页和历史页均可在 `limit=1` 时返回同一行的两个通知，前页游标准确落在行首。 |
| 真实回放 | 固定基线 14 条通知逐条类型化为 5 条事件、8 条 `completed`、1 条 `killed`，用户气泡和摘要泄漏均为 0，未生成分页边界。另 3 条追加状态通知及 14 条真实队友消息的分组结果符合预期。 |
| 自动化 | 复跑上一轮 14 个相关测试文件，并加入 `session-children.test.ts`，合计 144 项通过、0 失败。`git diff --check HEAD` 通过。 |
| 静态检查范围 | 工作树内 13 个未跟踪的临时探针参与默认收集。原地 `tsc --noEmit --incremental false` 有 4 个诊断，均在探针引用的 `/tmp/pmux-review/session-parser-old.ts`。原地 `pnpm lint` 的 13 个错误、4 个警告均来自临时探针。按 `git ls-files` 复制当前源码及规格（含所有待交付差异），使用仓库配置与依赖执行完整 `tsc --noEmit`、ESLint，均通过。 |

本次审查和修正覆盖解析、统计和分页入口。卡片交互使用既有组件测试，未重跑浏览器实机或生产构建。

## 交付前独立复验（2026-12-07，Claude Code）

由 Claude Code 独立复跑，不采信上一轮的自述结论。

| 项目 | 本次实测 |
| --- | --- |
| 残留调试文件 | 工作树内遗留 13 个未跟踪的临时探针（`tests/unit/lib/__probe_*_tmp.test.ts`），其中 5 个引用仓库外的 `/tmp/pmux-review/session-parser-old.ts`。上一轮记录的 `tsc` 4 个诊断与 `lint` 13 个错误全部来自这些探针。删除探针后原地 `pnpm tsc --noEmit` 与 `pnpm lint` 均通过，不再需要"复制到干净目录再执行"的绕行方式。 |
| 用例超时缺陷 | `claude-protocol-message-stats.test.ts` 在 14 文件并行时稳定超时失败（实测 5117ms，超出 vitest 默认 5000ms 上限）。成因是用例为隔离 `os.homedir()`（`PROJECTS_DIR` 在模块加载期求值）而把 `import('@/lib/stats/jsonl-parser')` 放在用例体内，模块图加载成本计入单例超时。已为该用例显式设置 30 秒上限，与仓库既有 `tests/unit/lib/worktree-tools.test.ts` 的写法一致。 |
| 自动化检查 | 原地 `pnpm lint` 无问题；`pnpm tsc --noEmit` 通过；`git diff --check HEAD` 无空白错误。15 个相关测试文件 144 项全部通过、0 失败（含 `session-children.test.ts`）；`pnpm exec vitest --clearCache` 后冷缓存重跑同样 144 项通过、耗时 10.64s，确认冷启动下不再触发超时。规格文件已由 Git 跟踪。该数字取自词表补齐之前的用例集快照，随后新增的两条词表用例不计入其中，交付树的最新数字见下两节。 |
| 统计计数复核 | 独立确认 v3 缓存经正常入口重建为 v4，项目、会话、日、小时、总览五个口径一致为 5 条；纯信封计 0，混合正文、命令、附图、工具结果仍各计 1。 |
| 真实转录回放 | 用主转录 `3d403f09-46b0-4aec-af42-d89f7703f57f.jsonl` 的全部 342 条 `user` 记录过真实解析器：334 个条目，其中通知 19 条（事件形态 7、状态形态 12），用户气泡 11 条。首轮回放发现 1 条气泡仍以 `<artifact-content-authored-by-others/>` 开头（压缩摘要），据此补齐词表；修复后该气泡起始为摘要正文，全量气泡中不再有以信封标签开头的项。摘要内被移除的其余内容经逐标签计数确认仅 1 个完整 `<system-reminder>` 块，属成对块过滤的既定行为。 |
| 词表取证 | 扫描 `~/.claude/projects/**/*.jsonl` 共 95 个文件、按 `user` 文本首个开标签计数：词表外标签仅 `artifact-content-authored-by-others` 1 次，词表内出现的 7 种标签均已覆盖。 |
| 词表补齐后的自动化检查 | 原地 `pnpm tsc --noEmit` 通过（无诊断）；`pnpm lint` 报 `No issues found`；`git diff --check HEAD` 无空白错误。16 个相关测试文件 148 项全部通过、0 失败，耗时 10.28s（含新增的 `transcript-notification-baseline.test.ts` 与词表补齐后新增的两条回归用例）。 |

## 独立复核后的修正（2026-12-07，Claude Code）

以多角度并行评审复查本次差异，共产出 4 条发现。每条先在真实代码上复现，再对照规格判定，不直接采信评审结论。处置与理由见[实施记录](./build.md)。

| 项目 | 本次实测 |
| --- | --- |
| 评审结论复核 | 4 条发现逐条复现。信封内通知与围栏代码块两条与规格第 11、6 条一致，按边界补写处理，不改行为；结构不完整缓存与计数口径两条属实并已修复。取证基于本机 89 个转录文件：信封块 90 个，其中包含任务通知的 0 例；含词表标签的围栏代码块 1 处。 |
| 缓存结构校验 | 写入 `{"version":4,"lastComputedDate":"<昨日>"}`（缺 `days`）后 `getStatsCache()` 不再抛 `TypeError`，按重建路径生成第 4 版缓存并写入正确计数；`days` 为 `null` 时同样重建。 |
| 日报计数 | 隔离 HOME 下 4 条 `user` 记录（正文、系统提醒、命令输出、命令记录）生成的摘要提示词为 `msgs=2`，只含正文与命令记录，首条消息为正文，不含任何信封标签。 |
| 会话头部计数 | Claude 记录 5 条（正文、系统提醒、队友信封、工具结果、助手回复）计为用户消息 1 条、助手消息 1 条、工具 0 次；Codex 用例计数不变。 |
| 语料实测 | 在日报与统计实际读取的文件集（`collectJsonlFiles()` 返回的 13 个转录文件）上，会话头部用户消息数由 55 条降至 29 条，日报用户消息数由 54 条降至 46 条；只统计 2026-12-07 当日时，日报由 10 条降至 8 条。两处共用同一信封判定。统计侧按规格第 8 条沿用原口径，把仅含 `tool_result` 块的记录计入用户消息数（这 13 个文件中 560 条），因此与前两者仍有该差距。 |
| 真实转录回放 | 主转录已增长到 469 条 `user` 记录，重放后得到 1498 个条目、12 个用户气泡、19 条通知，以信封标签开头的气泡 0 个。其中 22 条纯信封记录按新口径计 0，447 条计入统计。 |
| 自动化检查 | 原地 `pnpm tsc --noEmit` 通过；`pnpm lint` 报 `No issues found`；18 个相关测试文件 165 项全部通过、0 失败，耗时 28.85s。 |

本轮未重跑浏览器实机验证与生产构建，沿用上一轮记录。验收标准 7 的"14 条通知基线"原先仅由一次性脚本执行，现已把主转录前 1282 行中的 14 条真实投递固化为 `tests/fixtures/transcript-notification-baseline.jsonl`，由 `tests/unit/lib/transcript-notification-baseline.test.ts` 直接回放（5 条事件形态、8 条 `completed`、1 条 `killed`），证据可在仓库内复现。

## 命令与通知解析回归

| 验收条件 | 本次检查 |
| --- | --- |
| 13 | 数组命令后接“继续”或 Monitor 通知，在完整、增量和按轮读取中均保留对应条目，协议回显无气泡。 |
| 14 | 分块 `/model`、`opus` 和命令标记解析为 `/model opus`。含附加文字时摘要只取正文；分块 `/exit` 单独产生退出条目，分页游标仍指向上一条真实输入。提交对话覆盖纯命令及命令附加正文。 |
| 15 | 事件和结果正文均包含嵌套同名字段及 `failed` 字样。事件仍是 Monitor 卡片，完成卡片保留外层 `completed` 状态，两个字段的全文均匹配输入。 |
| 16 | 逐一用 `result`、`usage`、三个用量字段、`output-file`、`tool-use-id` 和 `note` 开始截断通知。气泡和摘要保留“请检查”，后一条完整 Monitor 仍可读取。提交对话另验无后续通知的截断 `result`。 |

- 修复前执行 `pnpm exec vitest run tests/unit/lib/{session-parser-claude,git-commit-conversation}.test.ts`，原有 50 项通过，新增 13 项均失败。
- 修复后执行 `pnpm exec vitest run tests/unit/lib/{transcript-notification-baseline,session-parser-claude,session-parser-codex,codex-jsonl-parser,timeline-turn-pagination,task-notification-item,git-commit-conversation,notification-center,notification-worker,question-notification,question-native-notification,claude-protocol-message-stats,child-session-history,agent-session-history-stats,timeline-server-initial-delivery,session-children}.test.ts`，162 项通过。另执行 `pnpm exec vitest run tests/unit/api/message-counts.test.ts tests/unit/lib/daily-report-protocol-count.test.ts`，3 项通过。
- `pnpm exec tsc --noEmit --incremental false`、`pnpm lint` 和 `git diff --check HEAD` 均通过。本轮验证使用 JSONL 回归样本和既有组件测试，未执行浏览器实机验证或生产构建。

## 第二轮多角度评审后的修正（2026-12-07，Claude Code）

| 项目 | 本次实测 |
| --- | --- |
| 多命令名回归复现 | 把 `readClaudeUserText` 的文本块兜底改回改造前的全局命令写法后，新增的两条用例同时失败：解析器用例得到 `['/compact auto','/compact auto']`，提交对话用例得到 `'/compact auto\n/compact auto'`；恢复修复后两条均通过。 |
| 修复后的行为 | 同一命令名分处不同文本块时仍合并为 `/model opus`；一条记录含 `/model` 与 `/compact auto` 两个命令名时，各块保留自己的命令，结果为 `['/model','/compact auto']`，提交对话输出 `/model\n/compact auto`。 |
| 计数口径复核 | 用真实导出函数在 `collectJsonlFiles()` 返回的 13 个转录文件上复测：会话头部由 55 条降至 29 条，日报由 54 条降至 46 条，仅 2026-12-07 当日的日报由 10 条降至 8 条；统计侧统计到的非信封用户记录为 606 条，其中仅含 `tool_result` 块的记录 560 条，这部分沿用规格第 8 条的原口径。 |
| 子代理分组边界 | 扫描 90 个转录文件：主转录中的侧链用户记录为 0 条，3748 条侧链用户记录全部位于 `subagents/` 下的子转录；子转录不参与分组，通知按顶层条目渲染，因此分组丢弃通知在当前语料不可达。 |
| 自动化检查 | 原地 `pnpm tsc --noEmit` 无诊断；`pnpm lint` 报 `No issues found`；`pnpm exec vitest run` 全量 266 个测试文件中 265 个通过、1 个跳过，2718 项用例中 2704 项通过、14 项跳过，耗时 160.08s。 |

本轮仍未重跑浏览器实机验证与生产构建，沿用上一轮记录。
