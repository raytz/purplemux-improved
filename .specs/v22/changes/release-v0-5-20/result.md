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

## 远端发布与包验证

- 发布提交 `043479878a6f0c35ed64b5e6cd8b19da155d7e5a`；附注标签对象 `d102eba1afda8f39f10f24ebdfd9020f3cda206f` 解引用为发布提交。
- [Actions 47683156069](https://github.com/stirp/purplemux-improved/actions/runs/47683156069) 的 check、publish-npm 和 github-release 均成功；远端单元测试 2600 项通过、15 项跳过，CLI 测试 160 项通过。
- [GitHub Release v0.5.20](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.20) 已公开，非草稿、非预发布。
- 官方 registry 和本机 npm 镜像均返回 latest 0.5.20，官方元数据的 gitHead 与发布提交一致。镜像获取的 tarball SHA-512 与官方 dist.integrity 一致；包共 1311 项，必要文件、Node 要求、Koffi 与依赖分类、两个 CLI 的帮助及离线 Skill 共四项检查通过。
- 直接从官方 registry 下载时多次遇到 TLS EOF 或 ECONNRESET；上述包内容检查使用镜像 tarball 和官方元数据校验，不声称直接从官方源下载成功。镜像 tarball 位于 `/tmp/purplemux-v0.5.20-official/purplemux-improved-0.5.20.tgz`，名称中的 official 为本机目录命名，并非下载源。
- 没有进行服务重启、浏览器或桌面实机验收。仍在运行的服务保持 0.5.19，全局 CLI 安装为 0.5.20。
