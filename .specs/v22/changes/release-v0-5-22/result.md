# v0.5.22 发布与验证

## 发布前检查

- 发布基线 main `87ae8c74c90b79f126f429f5833b3ad9f88b2f85`，包含 PR #110 和 PR #111；npm latest、GitHub Release 及包版本均为 0.5.21。
- Node v24.14.1、pnpm 12.11.2；冻结安装、完整 `pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 通过。使用 `npm version 0.5.22 --no-git-tag-version` 更新版本；结构化比较确认 package.json 只改版本，锁文件无新增差异。
- `pnpm exec vitest run --maxWorkers=1`：265 文件通过、1 文件跳过；2730 项通过、14 项跳过，耗时 266.01 秒。`pnpm test:cli`：175 项通过、0 失败。
- 日志 `/tmp/purplemux-v0.5.22-{install,lint,types,unit,cli,build}.log`。没有升级本机安装或重启服务；未执行浏览器或桌面实机验收。
