# v0.5.17 实施与验证记录

## 实施

- 发布前 main：`a67067fb4fdb2cea43d7b25c5299214ba879be55`，从干净工作区快进至 origin/main。
- npm latest、GitHub 最新 Release 和包版本均为 0.5.16；包含 PR #102 的 Claude 多题答题卡与网页／终端作答桥接。
- 复用发布流程和包布局（KISS/DRY），不新增产品行为或依赖（YAGNI）。

## 验证

- 本机 Node v24.14.1、pnpm 12.11.2。`npm version 0.5.17 --no-git-tag-version` 更新版本；结构化比较确认 package.json 仅版本变化、锁文件未变。
- 完整 `pnpm lint`、`pnpm tsc --noEmit` 均退出 0。
- `pnpm exec vitest run --maxWorkers=1`：248 文件通过、2 文件跳过，2515 项通过、14 项跳过，退出 0，耗时 268.04 秒；jsdom 导航提示未导致失败。
- `pnpm test:cli`：160 项通过、0 失败，退出 0。
- 本地日志 `/tmp/purplemux-v0.5.17-{lint,types,unit,cli}.log`；规格链接与差异格式检查通过，推送前远端 main 为 `a67067fb`、目标标签不存在。
- 远端发布和正式包验证待完成；未执行完整全局安装、浏览器或桌面实机验证。
