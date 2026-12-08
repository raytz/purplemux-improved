# 实施与验证

## 发布前 CI 和边界复核（2026-12-08）

- 基线 CI 因临时探针写入不存在的固定 `/tmp` 路径而失败。将探针改为独立断言，不依赖外部目录。
- 检测器对不完整 Context 字段和标题不匹配的状态续行返回 `unknown`；缺少下边框且上边框非当前 pane 全宽时不按旧布局放行。队列遇到不确定状态保留正文，不粘贴或按 Enter。
- 最终代码的检测器及队列相关测试 97 项通过，完整 TypeScript 和改动文件 ESLint 通过。完整单 worker 单元测试在最后补充 Context 伪装检查前通过；最终提交还须通过 GitHub 发布工作流的完整测试。

## 结论与证据边界

两张截图展示了一条仍在队列中的待确认消息，以及一条多出“确定”前缀的原生消息。服务端 `createCodexInputReceipt` 与前端 `useTimeline` 都调用严格的 `matchesInputMessage`；正文不同会同时造成未确认队列及两个气泡。单纯移除前端占位不能解决后端队列停滞。

源码存在确定性缺口：原 `isCodexTuiReadyContent` 接受带已有文本的输入框，随后 `pasteText` 会追加内容。首轮可控测试覆盖此路径。后续根据用户“Chat 输入进入隐藏 TUI”的定位，发现并修复了连接/重连自动聚焦隐藏终端、隐藏终端仍接受输入的上游路径，详见下文。没有取得截图对应会话的原生日志或重演当时设备的完整过程；本记录不将额外内容归因于用户手动 Terminal 操作。

## 实施

- `src/lib/codex-input-state.ts`：结合保留 SGR 的终端快照与光标位置识别空输入框。暗色占位文字不算正文；RGB/索引色参数不误作暗色属性；已有文字、已覆盖的附件/粘贴标记及多行输入形态阻止投递。
- `src/lib/tmux.ts`：既有快照函数增加可选转义序列参数，默认行为不变；新增只读光标查询，读取失败返回 null。
- `src/lib/input-queue-server.ts`：在写入前检查，存在正文返回 `terminalHasDraft`，无法识别返回既有 `terminalNotReady`。记录消息 ID、会话 ID 及识别状态，不记录正文。迟到回执检查仍先于写入检查。
- `src/lib/input-queue.ts`、`web-input-bar.tsx`、11 个语言资源：传递明确错误并保留待发原文、附件；桌面及移动端共用提示，其他语言沿用现有英文回退惯例。
- 复用既有队列串行、重试及严格回执规则，不引入相似文本去重、自动清空终端或自动重发。检测逻辑与投递/显示职责分离，没有新增依赖或配置（KISS、DRY、单一职责）。

## 首轮自动化验证（2026-10-24）

| 检查 | 结果 |
| --- | --- |
| `pnpm exec vitest run tests/unit/lib/codex-input-state.test.ts tests/unit/lib/input-queue-server.test.ts tests/unit/lib/codex-input-receipt.test.ts tests/unit/lib/input-message-match.test.ts tests/unit/lib/timeline-display-hook.test.ts tests/unit/lib/input-queue.test.ts tests/unit/lib/queued-message-display.test.ts` | 7 个文件、85 项通过 |
| `pnpm exec vitest run tests/unit/lib/native-command-input.test.ts tests/unit/lib/codex-tui-ready-detector.test.ts tests/unit/lib/tmux-paste.test.ts tests/unit/lib/input-queue-api.test.ts` | 4 个文件、61 项通过；两组共 146 项 |
| 增加诊断日志后重跑 `input-queue-server.test.ts` | 13 项通过，不重复计入总数 |
| `pnpm exec tsc --noEmit` | 完整类型检查通过 |
| `pnpm exec eslint` + 本次改动的 TS/TSX 文件列表 | 通过；新增 UI 用例和最后的服务端日志修改也分别检查通过 |
| 11 个 `messages/*/terminal.json` 解析及新增键检查 | 通过 |
| `pnpm exec next build --webpack` | 失败：类型检查、编译成功；`/tools-required` 页面数据收集报 `ReferenceError: self is not defined`。首次输出被命令包装器压缩，使用 `rtk proxy pnpm exec next build --webpack` 重跑取得完整错误；不能标记完整构建通过。软链接依赖环境采用 Webpack |
| `pnpm build:server` | 通过，生成 `dist/server.js` |
| `git diff --check`、本需求 Markdown 链接及 depends_on 目标检查 | 通过 |

## 验收映射

1. 空输入及真实样式的随机占位提示：`codex-input-state.test.ts`；另只读采集当前本地 Codex 的真实快照和光标，返回 `empty`，未注入文字或按键。
2. 带“确定”的输入框：服务端集成测试确认首条及后续条目保留、60 秒不自动投递、没有 paste/Enter/清空调用；检测器覆盖光标移到开头、RGB 参数、附件/粘贴标记和多行形态。
3. 清理后重试：同一测试中模拟终端变空，仅粘贴原文一次并发送 Enter；迟到回执优先检查独立用例通过。
4. 未就绪及原匹配边界：缺失光标、弹窗、禁用、旧同文、附件身份及会话切换回归通过。
5. 严格匹配与合并：额外前缀不确认；既有时间线乱序、重连、图片、同文消息用例通过。桌面/移动组件测试确认提示、保留原文、不自行重试或取消。

## 首轮限制与未完成的现场核实

- 本次代码修复是防止可验证的追加拼接路径；截图中额外前缀的最初来源仍待对应现场的终端/原生记录取证。
- 没有在用户运行中的会话发送测试消息，未操作截图中的历史队列，也未进行浏览器或另一台设备的实机验收。已有拼接记录仍按严格规则保留未确认状态；不将包含原文当成自动成功依据。
- 输入框识别依赖 Codex 当前的提示符、暗色占位和光标约定；CLI 改变渲染或无法读取时会保留消息而非盲目发送。终端快照与光标是两次只读查询，外部客户端同时改动终端仍存在竞争窗口。
- 未提交、推送或部署；依赖复用主工作区的 `node_modules` 软链接。

## 隐藏终端焦点修正（2026-10-24 后续验证）

### 定位与实施

`PaneContainer` 的 WebSocket `onConnected` 原先仅检查 pane 是否激活就调用终端 focus，没有检查终端可见性，也没有保护 Web 输入框当前焦点。桌面零高度终端和移动透明后台终端仍挂载，其 textarea 原先可聚焦、可输入。修复前新增隔离用例为 3 项失败、1 项通过，可控复现了隐藏终端接受 focus、输入和自定义按键的缺口。

- `src/hooks/use-terminal.ts`：集中处理 `inputEnabled`，隐藏时设置 xterm `disableStdin`、移出 Tab 顺序并释放已有焦点；阻止自动/延迟 focus、自定义按键和迟到的 onData，保留输出解析、标题、尺寸和解析回调。
- `pane-container.tsx`、`mobile-surface-view.tsx`、`terminal-container.tsx`：按实际可见性传入输入开关并设置 `inert`；重连不抢已有控件焦点。普通终端和主动打开的原生菜单仍允许交互。
- `src/hooks/use-native-commands.ts`：将首次聚焦移到可见 DOM 提交之后；既有发送及关闭语义、延迟布局聚焦和定时器清理继续保留。
- 聚焦与输入边界集中在现有 hook，桌面和移动端复用，不新增依赖或配置；可见性与后台输出生命周期分离（KISS、DRY、单一职责）。参考 [VSCode TerminalInstance](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/terminal/browser/terminalInstance.ts) 的 `focus`、`focusWhenReady`、`setVisible` 职责分离。

### 自动化与浏览器验证

| 检查 | 本轮结果 |
| --- | --- |
| `pnpm exec vitest run tests/unit/lib/terminal-surface-input.test.ts tests/unit/lib/terminal-input-isolation.test.ts tests/unit/lib/native-command-input.test.ts tests/unit/lib/terminal-websocket-flow.test.ts tests/unit/lib/terminal-typography-hook.test.ts tests/unit/lib/native-command-completion.test.ts` | 6 个文件、92 项通过 |
| `pnpm exec tsc --noEmit` | 完整类型检查通过 |
| `pnpm exec eslint`：5 个修改的源码文件、上述两个新增隔离测试、`terminal-websocket-flow.test.ts` 及浏览器夹具 | 通过，无错误或警告 |
| esbuild 打包 `tests/fixtures/terminal-input-isolation.tsx` | 通过；真实 React、useTerminal、useNativeCommands、TerminalContainer 和 xterm，next-intl 使用固定翻译 stub |
| agent-browser 独立会话 `input-focus-ws3uei7f`，本地隔离 HTTP 夹具，390 × 844 视口 | 桌面折叠布局及移动透明布局验证通过；未连接用户 PTY |
| `git diff --check`、本需求 Markdown 链接及 depends_on 检查 | 通过 |

浏览器逐项结果：

1. 桌面隐藏终端时，在 Web 输入“确定”，触发延迟终端 focus 后继续输入“严重：完整消息”，Web 保留完整文字，终端输入记录为空；Tab 跳到下一控件。
2. 切到移动隐藏布局后，再触发延迟 focus、追加“，移动端”，Web 草稿完整，终端记录仍为空，容器保持 inert。
3. 主动打开 `$` 菜单后，真实 xterm 获得焦点并收到 `$skill-test`；返回 Chat 后 Web 恢复焦点，等待超过 180ms 延迟回调窗口仍未被抢走。关闭时既有 Ctrl-E/Ctrl-U 清理指令按原语义保留。
4. 隐藏时写入 `NEW OUTPUT`，展开后输出仍可见；可见终端正常发送 `visible-input`，再次收起后不持有焦点，textarea 为 readOnly 且 tabIndex=-1。

验收 7 对应桌面/移动父组件接线测试及真实浏览器焦点/Tab 测试；验收 8 对应 hook 的隐藏、IME 229、粘贴/迟到 onData、输出/解析/标题测试；验收 9 对应原生命令回归、可见终端恢复测试及浏览器主动展开/关闭流程。显式 Web/命令发送仍通过原 WebSocket 通道，输入开关仅限制 xterm 的交互输入。

### 本轮边界

- 浏览器使用真实 xterm 的隔离夹具，中文通过浏览器文本插入验证；没有运行操作系统中文输入法候选交互，也未对用户设备或原会话做端到端验收。
- 连接回调通过父组件集成测试触发，浏览器夹具验证真实 DOM 焦点和输入行为；未在用户连接上制造断网重连或发送测试消息。
- 10 月该轮按 UI 影响执行浏览器验证，未重跑生产构建。当时最后一次完整构建在 `/tools-required` 失败；12 月的独立构建结果见文末。
- 首轮输入框残留检测继续保留。已发生的拼接消息、历史及未确认队列没有被自动修改；未提交、推送或部署。

## PR #88 多行草稿漏检修正（2026-10-24）

### 审查与实施

[审查意见](https://github.com/stirp/purplemux-improved/pull/88#discussion_r4367095297) 对应提交 `d14cfb935e04471a4b87544f1f62de832683d82f`。本轮读取 PR 时只有这一条代码审查意见，远程 CI `check` 已通过。

原 `readCodexInputState` 只检查提示符行及其下一行。`› \n\n  existing draft\n\n  GPT-6 · Full Access\n  ? for shortcuts` 配合起始光标 `{ x: 2, y: 0 }` 会错误返回 `empty`，允许队列追加正文。先补充验收 10 及回归用例，旧实现运行结果为 28 项通过、10 项失败，包含审查原样快照及队列误发送复现。

`src/lib/codex-input-state.ts` 改为先跳过屏幕末尾填充空行，再从底部连续状态区向上寻找分隔行；空输入框仅有提示符行和一个分隔空行，出现额外输入行即返回 `occupied`，包括只有空白的续行。不会在草稿第一个空行处停止，不依赖模型名称或自定义状态正文。保留已有就绪、光标、占位样式和附件检查，复用队列已有 `terminalHasDraft` 处理，无新增依赖或重复投递逻辑（KISS、DRY、单一职责）。

布局依据还核对了 [Codex composer_layout.rs](https://github.com/openai/codex/blob/main/codex-rs/tui/src/bottom_pane/chat_composer/composer_layout.rs) 的 textarea 底部一行留白及 footer 布局；本实现仍依赖当前终端布局，不新增 CLI 版本兼容承诺。

### 本轮验证

| 检查 | 结果 |
| --- | --- |
| 修改前 `pnpm exec vitest run tests/unit/lib/codex-input-state.test.ts tests/unit/lib/input-queue-server.test.ts` | 28 通过、10 失败，确认回归测试捕获原缺陷 |
| 修改后 `pnpm exec vitest run tests/unit/lib/codex-input-state.test.ts tests/unit/lib/input-queue-server.test.ts tests/unit/lib/codex-tui-ready-detector.test.ts tests/unit/lib/input-queue.test.ts tests/unit/lib/codex-input-receipt.test.ts tests/unit/lib/tmux-paste.test.ts` | 6 个文件、81 项通过 |
| `pnpm exec tsc --noEmit` | 完整类型检查通过 |
| `pnpm exec eslint src/lib/codex-input-state.ts tests/unit/lib/codex-input-state.test.ts tests/unit/lib/input-queue-server.test.ts` | 通过，无错误或警告 |
| `pnpm build:server` | 通过，生成 `dist/server.js` |

验收 10 映射：检测器覆盖审查原样快照、多重前置空行、空白行、尾部空行、暗色附件、正文中的快捷键提示文字、仅空续行及屏幕填充；正常空输入保留单行/多行自定义 footer、有无快捷键提示等兼容用例。服务端测试覆盖错误码、首条和后续消息原文及附件保留、60 秒不粘贴或发送 Enter，以及清空后显式重试只投递一次。

10 月 24 日该轮只运行服务端构建，未重跑浏览器验收或完整 Next 构建。此前 `/tools-required` 失败属于当时的验证记录。没有操作用户运行会话，没有提交、推送、回复或解决远程审查线程；工作区保留上一轮隐藏终端输入修复。

## Codex 带边框输入区（2026-12-05）

`IT-infrastructure` 的队列在粘贴前记录 `inputState=occupied`。现场 v0.174.0 以两条 343 列的 `─` 包围空输入行，光标在 `(2, 24)`，占位文字为暗色。旧检测器把下边框和状态栏一起算入连续非空行。用旧代码回放现场得到 `occupied`，仅在内存中将下边框换为空行就得到 `empty`。

12 月第一版检测器核对提示符上方的横线与下方最后一条横线。评审反例证实，这个条件会把无边框页脚分隔线误认为下沿，也会把草稿中的横线误认为下沿。该实现已由下节修订替代。

| 验收 11 及相关回归 | 本轮验证 |
| --- | --- |
| 修改前运行检测器和服务端队列测试 | 当时第一批 48 项中 42 通过、6 失败。补上裁切快照后，本次在独立目录使用 `git archive 14679fb5` 和第一版完整测试集复核，49 项中 42 通过、7 失败。 |
| 检测器、队列服务端、TUI 就绪、队列调度、输入回执、tmux 粘贴的 Vitest 测试 | 6 个文件、92 项通过。覆盖两代布局、ANSI 占位、正文、标记、伪边框和空白续行；模拟终端验证一次粘贴、一次 Enter，收到回执才出队。 |
| 真实标签页只读验证 | 通过项目的 `capturePaneContent`、`getPaneCursorPosition` 获取快照交给修改后的检测器，结果为 `empty`。未向用户会话投递、清空或重试消息，未在该会话执行端到端发送。 |
| 静态检查与生产构建 | 首轮工作树记录为通过（Next 生成 24 个静态页面，tsup 生成服务端包）。评审环境另报告 `tsc --noEmit` 退出 2，5 个错误涉及 `@git-diff-view/*` 与 `@types/hast`。本次独立复核条件与结果见下节。 |

## 评审回归复核（2026-12-05）

- **输入区识别（验收 11–12）**：复现无边框页脚横线导致拒发及草稿横线导致误发。现在根据提示行上方的边框、实际面板列宽、对应下沿和紧随其后的可识别页脚判断。历史 Markdown 横线、旧式空行及页脚后续分隔线各有回归用例。匹配圆角、粗线及带标题边框时用 `string-width` 计算终端列宽，包含中文标题。未知暗色正文按草稿保护；多行提示须能在当前可用列数下折行并拼成已知原生提示。任意用户草稿若与真实占位的字符、样式、光标位置完全相同，单帧快照无法区分两者。
- **采样与队列（验收 13）**：一次 tmux 命令列表采集带 ANSI 的画面及前后 pane ID、光标与尺寸。几何变化或缺行返回不可判定。写入前的 `terminalNotReady` 在空闲时每 5 秒复查；已知草稿保留至显式处理。取消因写入前检查失败的队首后，下一条仍走完整检查。
- **回执（验收 3、4、13）**：保留首次未绑定会话的发送。可能已写入后，显式重试必须先取得可读回执。会话未绑定、找不到文件或读取失败会保留队首；文件恢复后用原尝试时间查找迟到回执。服务端测试断言反复检查只产生一次粘贴及一次 Enter。
- **实机边界**：在目标 `IT-infrastructure` 标签页通过新快照入口只读验证；终端列宽 343、起始光标 `(2, 24)`，检测结果为 `empty`。队列写入与回执使用受控测试，未向该用户会话发送测试消息。

| 本轮检查 | 结果 |
| --- | --- |
| `PMUX_TEST_TMUX=1 PMUX_TEST_FISH=/usr/bin/fish pnpm exec vitest run tests/unit/lib/{codex-input-state,input-queue-server,codex-tui-ready-detector,input-queue,codex-input-receipt,tmux-paste,tmux-session-cwd,input-message-match,native-command-input,session-parser-codex}.test.ts` | 10 个文件、209 项通过、0 跳过。包含两条主要反例的队列写入次数、真实 tmux 与 fish、原生输入组件及 JSONL 匹配。React 输出既有的图片 `src=""` 警告。 |
| `pnpm exec tsc --noEmit`、`pnpm exec tsc --noEmit --incremental false` | Node v24.14.1、pnpm 12.11.2，均退出 0。首次检查与临时基线目录的依赖整理重叠，出现缺包等类型错误，退出 2。对工作树执行 `pnpm install --offline --frozen-lockfile --ignore-scripts` 恢复依赖后复查；这个环境没有复现评审报告的 5 个类型错误，未修改其他组件的类型声明。 |
| 改动 TypeScript 文件 ESLint、`git diff --check` | 均退出 0。ESLint 命令输出 Browserslist 数据更新时间提示。 |
| 最终工作树 `pnpm build` | 退出 0。Next 完成类型检查、编译和 24 个静态页生成；post-build 和 tsup 完成，生成 `dist/server.js`。 |

## PR #108 多个候选下沿

2026-12-06 核对[评审意见](https://github.com/stirp/purplemux-improved/pull/108#discussion_r4813646419)，本地 HEAD 与评审提交均为 `81a1fea1`。原逻辑先接受含分隔线的页脚，导致草稿里的整宽横线、`? for shortcuts` 及真实下沿能一起通过空框检查。

验收 15 在 `readFramedInput` 的页脚检查前验证下沿唯一性。若快照中再次出现与已校验下沿完全一致的行，则返回 `occupied`。比较沿用去除 ANSI 样式后的文本与原行位置，宽度或形状不同的分隔线仍由原页脚规则识别。

- 在修改实现前运行检测器与队列服务端测试，60 项通过、4 个新增用例失败。原始快照返回 `empty`，队列实际调用了模拟粘贴。
- 只读采集 `IT-infrastructure` 标签页，正常空框在 343 列、光标 `(2, 24)` 时仍返回 `empty`。未向用户会话注入消息。
- 修复后重新执行上一节列出的 10 个 Vitest 文件（启用真实 tmux 和 fish），213 项全部通过。新增服务端用例覆盖自动投递与显式重试，断言队首消息保留、粘贴及 Enter 均为 0 次。原生输入组件用例输出既有的图片 `src=""` 警告。
- `pnpm exec tsc --noEmit --incremental false`、三个改动 TypeScript 文件的 ESLint、`git diff --check` 和 `pnpm build` 均退出 0。生产构建生成 24 个静态页面及 `dist/server.js`。

## 移动端状态栏折行

2026-12-07，基线 `46492057`。受影响标签页的服务端日志在 08:35 至 08:36 记录 12 次粘贴前 `unknown`。只读采集的 50×30 快照中，光标位于 `(2, 24)`，暗色占位符和上下边框完整。权限、上下文及中英文会话标题占三行，另有一行快捷键。旧检测器将其中的标题续行视为未知页脚。

`src/lib/codex-input-state.ts` 使用已有的 `string-width` 按终端显示列宽判断下一个词是否能放进上一行，只在带框布局的页脚内合并同缩进的续行。物理边框、空行和快捷键行保留各自的边界。`src/lib/codex-tui-ready-detector.ts` 支持调用方提供已定位的提示符行，因此长状态栏仍可验证。队列仍使用原有的投递和回执流程。

- 实现前执行检测器和队列服务端两组测试，69 项通过，3 项失败。普通及长折行快照均返回 `unknown`，50 列用例中的粘贴次数为 0。
- 修复后通过 `capturePaneInputSnapshot` 只读复测同一标签页，实际带框快照返回 `empty`。服务端回归通过模拟队列验证一次正文粘贴、一次 Enter、收到回执后出队。未向用户会话发送测试消息，手机浏览器端到端发送尚未实测。
- `PMUX_TEST_TMUX=1 PMUX_TEST_FISH=/usr/bin/fish pnpm exec vitest run tests/unit/lib/{codex-input-state,input-queue-server,codex-tui-ready-detector,input-queue,codex-input-receipt,tmux-paste,tmux-session-cwd,input-message-match,native-command-input,session-parser-codex,native-command-completion,codex-status-line}.test.ts` 通过 252 项。包括不完整或重复边框、草稿、状态栏中的独立未知行、宽屏及旧布局。
- Node v24.14.1、pnpm 12.11.2。四个改动 TypeScript 文件通过 `pnpm exec eslint`，已有规格通过 `git ls-files --error-unmatch` 检查。
- `pnpm exec tsc --noEmit --incremental false`、`git diff --check` 和 `pnpm build` 均通过。生产构建生成 24 个静态页面及 `dist/server.js`。

## 移动端折行审查修正

2026-12-07 完成验收 17、18。初次修复只用缩进和列宽推测续行。50 列下，独立的 `Network error · retrying` 可以混入状态栏，合法的 `Full Access` 与 `Context 50% used` 也可能互相拼接。另有启动轮询只检查末尾八行，空输入框位于长页脚上方时无法合成 `session-start`。

- `src/lib/codex-input-state.ts` 保留可独立识别的状态行。需要拼接时逐字段验证，把自由文本尾段与同一 pane 的标题比对，兼容中英文标题的词间换行和词内换行。`src/lib/tmux.ts` 同时采集几何信息和标题，采样前后任一项变化就丢弃快照。
- `src/lib/input-queue-server.ts` 与 `src/lib/status-manager.ts` 复用检测器。启动时先确认进程和常规提示符；常规检查未识别时，完整快照中的空框可触发已有的就绪转换。实际队列投递仍自行检查空框，等待本条消息回执。
- 实现前的四组回归共 92 项通过、9 项失败、12 项跳过。另行增加“合法状态行后再接折行标题”的组合用例，先复现 `unknown`，修正独立行边界后通过。
- `PMUX_TEST_TMUX=1 PMUX_TEST_FISH=/usr/bin/fish pnpm exec vitest run tests/unit/lib/{codex-input-state,input-queue-server,codex-review-state,codex-tui-ready-detector,input-queue,codex-input-receipt,tmux-paste,tmux-session-cwd,input-message-match,native-command-input,session-parser-codex,native-command-completion,codex-status-line,status-refresh-snapshot}.test.ts` 共 280 项通过。覆盖自动及手动重试时零写入、合法输入一次粘贴和一次 Enter、首次启动就绪与队列释放，以及 tmux 标题变化。
- 只读复核原标签页的 50 列真实快照：使用实际 pane 标题返回 `empty`，对照使用无关标题返回 `unknown`。首次发送的生命周期由模拟终端与队列回归验证，未在手机浏览器中向真实会话发送消息。
- `pnpm exec tsc --noEmit --incremental false`、九个改动 TypeScript 文件的 ESLint、`git diff --check`、规格跟踪检查及 `pnpm build` 通过。Next 生成 24 个静态页面，tsup 生成 `dist/server.js`。

## srp-desktop 自定义状态栏（2026-12-08）

- 基线 `110f55a0`；SSH 只读检查 `srp-desktop` 的工作区 `ws-A99VcA`、Codex 标签页 `tab-vZG5H6`。运行服务使用 0.5.23、Codex CLI 0.174.0；队列 1 条，错误为 `terminalNotReady`，标签页状态为 idle。按消息 ID 检索当前留存日志，229 次记录均为 `input retained before paste` 且状态为 `unknown`，未发现该消息的写入日志；这仅说明可见日志范围。
- 同一 tmux 命令取得前后几何和标题一致的 ANSI 快照，161×40、光标 `(2,36)`、上下边框与空占位完整。状态行包含 `Context 43% left` 及自定义字段，旧检测器对真实快照返回 `unknown`。不保存消息正文或完整终端画面，不向现场粘贴、提交、取消或重试。
- 按验收 19 扩展 `src/lib/codex-input-state.ts` 的已知页脚字段，识别 `Context <百分比>% left`；继续要求完整输入框、光标、占位和可信页脚证据。扩展不引入新的输入通道或重复实现（KISS/DRY），沿用现有队列、回执及边界检查。
- 修改实现前，检测器与队列两组共 85 项测试中 83 项通过、2 项失败，分别复现真实布局返回 `unknown` 和队列零次粘贴。修复后同一实时只读快照返回 `empty`，两组共 85 项通过；之后额外增加状态栏折行变体并纳入下述完整相关回归。真实消息仍留在远端原队列，未在现场端到端发送。
- `PMUX_TEST_TMUX=1 PMUX_TEST_FISH=/usr/bin/fish pnpm exec vitest run --maxWorkers=1 tests/unit/lib/{codex-input-state,input-queue-server,codex-review-state,codex-tui-ready-detector,input-queue,codex-input-receipt,tmux-paste,tmux-session-cwd,input-message-match,native-command-input,session-parser-codex,native-command-completion,codex-status-line,status-refresh-snapshot}.test.ts`：14 文件、289 项通过，含真实 tmux/fish 测试、模拟队列一次粘贴和 Enter、草稿/未知页脚/重复下沿保护及折行回归。
- `pnpm exec tsc --noEmit --incremental false`、改动 TypeScript 文件 ESLint 和 `pnpm build` 通过；日志 `/tmp/purplemux-srp-footer-{before,after,regression,types,eslint,build}.log`。浏览器实机发送未执行；远端服务未部署、未重启，不能声称线上问题已解决。队列为进程内存数据，重启前需保存队列正文。
