# v0.5.20 实施与验证记录

## 本地准备

- 发布基线为 main `6f550b3a7ba8e89208f8738c8d308354dd3e2e51`，npm latest 与 GitHub Release 均为 0.5.19；包括 PR #108 的 Codex 输入和队列修复。
- Node v24.14.1、pnpm 12.11.2；冻结依赖安装、`npm version 0.5.20 --no-git-tag-version`、`pnpm build` 和 `pnpm pack` 成功。
- 使用 `npm install -g /tmp/purplemux-improved-0.5.20.tgz --ignore-scripts --no-audit --no-fund` 更新原 npm 全局安装；版本 0.5.20，两个 CLI 的 `--help`、node-pty 实际运行 shell、Koffi 加载通过。忽略安装脚本与项目应用更新器的安装策略一致；并未验证全部平台。
- 已运行服务的进程目录为独立的 0.5.19 更新目录，未重启或修改活动指针；本机全局安装的新版本将在服务切换或后续重启后才会生效。
- `pnpm lint`、`pnpm tsc --noEmit` 通过；`pnpm test:cli` 160 项通过、0 失败。
- 并发构建与检查时单元测试出现终端键盘 UI 超时及后续 act 重叠错误，主动中止该轮；在构建及检查结束后单独重跑，以重跑结果为准。
- 单独重跑 `pnpm exec vitest run --maxWorkers=1`：256 文件通过、1 文件跳过；2608 项通过、14 项跳过，退出 0，耗时 276.77 秒。日志位于 `/tmp/purplemux-v0.5.20-unit-retry.log`。
- 构建、静态检查、CLI 与本地安装日志位于 `/tmp/purplemux-v0.5.20-{build,lint,types,cli,global-install}.log`；package.json 结构化比较仅版本变化，锁文件无新增差异。
- 未执行浏览器或桌面实机验收；本地构建安装与 CLI 检查不代表当前服务已切换或完整交互验收。
