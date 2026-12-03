# 验证记录

- 验收 1 和 4 已通过 SSH 提取截图对应的三条记录，再使用 `parseCodexContent` 和 `groupTimelineEntries` 本地回放。现场命令缺少父调用 ID，回放得到独立的 exec 脚本和 Bash 卡片。Bash 卡片保留 895 个字符的命令输出。
- 验收 2：分组及 jsdom 组件测试覆盖多命令计数、失败状态、并发归属不明时保留原文、点击展开后查看脚本和结果。
- 验收 3：`pnpm exec vitest run` 选择 session-parser-codex、timeline-tool-groups、tool-result-content、timeline-turn-pagination 和 timeline-tasks 五组测试，共 77 项通过。覆盖分批追加与历史回放。组件测试最后单独重跑 20 项通过。
- `pnpm exec tsc --noEmit`、改动文件的 ESLint、`pnpm build` 均通过。
- 实机证据来自会话日志，界面交互证据来自 jsdom。此次排查未更新 srp-desktop 的安装，未在其桌面窗口做升级后验收。

评审复测覆盖 6 组共 89 项，全部通过。新增用例覆盖相同 ID 的脚本和命令分别配对输出、结果先于命令、空脚本、两代事件的两种到达顺序、多参数 shell、超时、中断、空命令和运行中脚本的展开与手动折叠。11 个语言包均包含脚本入口词条。改动文件 ESLint、完整 TypeScript 检查和生产构建通过。

2026-12-04 PR #104 复测运行了 session-parser-codex、timeline-display-hook、timeline-tool-groups、timeline-turn-pagination 和 timeline-server-initial-delivery 五组测试，86 项通过。解析到分组的用例检查两种顺序下的命令计数、多行正文与脚本归属。WebSocket 追加用例检查原位置升级、稳定卡片 ID 和跨轮复用执行 ID。改动文件 ESLint、`pnpm exec tsc --noEmit`、`pnpm build` 均通过。
