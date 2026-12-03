# 验证

`pnpm exec vitest run tests/unit/lib/task-progress-item.test.ts tests/unit/lib/timeline-tasks.test.ts tests/unit/lib/session-parser-codex.test.ts` 通过 40 项。组件测试从连续三条 Codex 计划调用生成时间线，检查标题、进度和步骤顺序，并覆盖清空计划和 Claude 快照。

`pnpm exec tsc --noEmit`、改动文件 ESLint 和 `pnpm build` 均通过。显示验证使用本地组件 DOM，srp-desktop 的桌面效果待升级后复核。

评审后与命令显示一起复测 6 组共 89 项，全部通过。覆盖快照标签、空白与重复 ID、成功回执消费及失败回执保留。完整 TypeScript 检查、改动文件 ESLint 和生产构建通过。
