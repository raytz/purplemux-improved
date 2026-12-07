# v0.5.21 实施与验证

## 发布前准备

- 基线 main `8a8b69b5b663dad7c9e5f0adab8cae3aa921b834`，包含 PR #101 子路径部署及审查修复；npm latest、GitHub Release 和 package.json 均为 0.5.20。
- Node v24.14.1、pnpm 12.11.2；冻结安装成功，使用 `npm version 0.5.21 --no-git-tag-version` 更新版本。
- 未跟踪 `.f12-tmp/` 为独立的本地 Next 临时构建目录；保留原样，未纳入提交或包。`pnpm lint --ignore-pattern '.f12-tmp/**'` 通过，完整 `pnpm tsc --noEmit` 通过。
- `pnpm exec vitest run --maxWorkers=1`：261 个文件通过、1 个跳过；2661 项通过、14 项跳过。`pnpm test:cli`：175 项通过、0 失败。
- `pnpm build` 和 `pnpm pack` 成功；本地包 1312 项，必要文件存在，临时目录与 `.env*` 未打包，两个 CLI 的 `--help` 和离线 `skill` 四项检查通过。打包后的 server bundle 包含子路径解析器，不依赖包外 `scripts/read-base-path.cjs`；这是源码/包结构检查，并非服务端及浏览器实机验收。
- 检查日志 `/tmp/purplemux-v0.5.21-{install,lint,types,unit,cli,build,pack}.log`。未升级本机安装，未重启运行中的服务。

## 发布与正式包验证

- 发布提交 `464920577d0c1afac63f5c6da24c9dd2287887ae`，附注标签对象 `b483af0307903e38ff8f241fcb3ce12c4d4bcaf6` 解引用到发布提交。
- [Actions 47725088873](https://github.com/stirp/purplemux-improved/actions/runs/47725088873) 的 check、publish-npm 和 github-release 均成功；远端单元测试 2653 项通过、15 项跳过，CLI 测试 175 项通过。
- [GitHub Release v0.5.21](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.21) 已公开，非草稿、非预发布；发布携带 provenance。
- npm 官方 registry 的 latest 和版本均为 0.5.21，gitHead 与发布提交一致；正式 tarball 从官方源下载，SHA-512 与官方 dist.integrity 一致。包共 1312 项，必要文件、Node 要求和依赖分类、两个 CLI 的帮助和离线 Skill、子路径解析代码随包存在均通过检查。镜像包也与官方完整性值一致。
- npm 发布返回 HTTP 202 后约数分钟公开，未重复发布。首次 npm 直接下载遇到 TLS ECONNRESET，使用 curl 重试后官方包下载并检查成功。正式包 `/tmp/purplemux-v0.5.21-npmjs/purplemux-improved-0.5.21.tgz`，检查脚本 `/tmp/purplemux-v0.5.21-verify-package.py`。
- 未执行本次浏览器或桌面实机验收、未升级本机安装或重启服务；包结构和 CLI 检查不代表这些验收通过。
