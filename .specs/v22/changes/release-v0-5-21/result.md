# v0.5.21 实施与验证

## 发布前准备

- 基线 main `8a8b69b5b663dad7c9e5f0adab8cae3aa921b834`，包含 PR #101 子路径部署及审查修复；npm latest、GitHub Release 和 package.json 均为 0.5.20。
- Node v24.14.1、pnpm 12.11.2；冻结安装成功，使用 `npm version 0.5.21 --no-git-tag-version` 更新版本。
- 未跟踪 `.f12-tmp/` 为独立的本地 Next 临时构建目录；保留原样，未纳入提交或包。`pnpm lint --ignore-pattern '.f12-tmp/**'` 通过，完整 `pnpm tsc --noEmit` 通过。
- `pnpm exec vitest run --maxWorkers=1`：261 个文件通过、1 个跳过；2661 项通过、14 项跳过。`pnpm test:cli`：175 项通过、0 失败。
- `pnpm build` 和 `pnpm pack` 成功；本地包 1312 项，必要文件存在，临时目录与 `.env*` 未打包，两个 CLI 的 `--help` 和离线 `skill` 四项检查通过。打包后的 server bundle 包含子路径解析器，不依赖包外 `scripts/read-base-path.cjs`；这是源码/包结构检查，并非服务端及浏览器实机验收。
- 检查日志 `/tmp/purplemux-v0.5.21-{install,lint,types,unit,cli,build,pack}.log`。未升级本机安装，未重启运行中的服务。
