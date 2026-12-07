# v0.5.22 发布与验证

## 发布前检查

- 发布基线 main `87ae8c74c90b79f126f429f5833b3ad9f88b2f85`，包含 PR #110 和 PR #111；npm latest、GitHub Release 及包版本均为 0.5.21。
- Node v24.14.1、pnpm 12.11.2；冻结安装、完整 `pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 通过。使用 `npm version 0.5.22 --no-git-tag-version` 更新版本；结构化比较确认 package.json 只改版本，锁文件无新增差异。
- `pnpm exec vitest run --maxWorkers=1`：265 文件通过、1 文件跳过；2730 项通过、14 项跳过，耗时 266.01 秒。`pnpm test:cli`：175 项通过、0 失败。
- 日志 `/tmp/purplemux-v0.5.22-{install,lint,types,unit,cli,build}.log`。没有升级本机安装或重启服务；未执行浏览器或桌面实机验收。

## 发布与正式包

- 发布提交 `ff0c9d04cd7b33ea466d6e5438a5a3f82312d36f`；附注标签对象 `c061d474d7bf331b59da420eceaef89703aaa67c` 解引用到发布提交。
- [Actions 47784429640](https://github.com/stirp/purplemux-improved/actions/runs/47784429640) 的 check、publish-npm、github-release 均成功；远端单元测试 2722 项通过、15 项跳过，CLI 测试 175 项通过。
- [GitHub Release v0.5.22](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.22) 已公开，非草稿、非预发布。
- npm 官方 registry 的 latest、版本为 0.5.22，gitHead 与发布提交一致；正式包从官方源下载，SHA-512 与官方 dist.integrity 一致，共 1315 项。必要文件、Node 要求、依赖分类、两个 CLI 的 `--help` 与离线 `skill` 检查通过，子路径解析器包含在服务 bundle 中。
- 发布接受后元数据与 tarball 分别同步；tarball 曾返回 404，重试后下载并验证成功，未重复发布。验证时本机默认 npm 镜像 latest 仍为 0.5.21；官方源已可使用。正式包 `/tmp/purplemux-v0.5.22-npmjs/purplemux-improved-0.5.22.tgz`，验证脚本 `/tmp/purplemux-v0.5.22-verify-package.py`。
- 未执行浏览器或桌面实机验收，未升级本机安装、未重启服务；CLI 和包验证不等于上述验收。
