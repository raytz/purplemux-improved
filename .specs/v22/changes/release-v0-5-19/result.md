# v0.5.19 实施与验证记录

## 实施

- 发布前 main：`4348dc2be822a1b2891c6f84fe4a398b489a0a5e`，与 origin/main 一致，工作区干净。
- npm latest、GitHub 最新 Release 和包版本均为 0.5.18；包含 PR #107 的通知历史、去重及来源会话恢复。
- 复用发布流程和包布局（KISS/DRY），不新增产品行为或依赖（YAGNI）。

## 验证

- 本机 Node v24.14.1、pnpm 12.11.2。`npm version 0.5.19 --no-git-tag-version` 更新版本；结构化比较确认 package.json 仅版本变化、锁文件未变。
- 完整 `pnpm lint`、`pnpm tsc --noEmit` 均退出 0。
- `pnpm exec vitest run --maxWorkers=1`：255 文件通过、2 文件跳过，2575 项通过、14 项跳过，退出 0，耗时 263.03 秒。
- `pnpm test:cli`：160 项通过、0 失败，退出 0。
- 本地日志 `/tmp/purplemux-v0.5.19-{lint,types,unit,cli}.log`；规格链接与差异格式检查通过，推送前远端 main 为 `4348dc2b`、目标标签不存在。
- 远端发布和正式包验证待完成；未执行完整全局安装、浏览器或桌面实机验证。
