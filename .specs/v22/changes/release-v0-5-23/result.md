# v0.5.23 发布与验证

## 发布前检查

- 发布基线 main `48715409c2a2ac9167d5ade2f7cd6e0e3fcfe964`，包含 PR #112；npm latest、GitHub Release 及包版本均为 0.5.22。
- Node v24.14.1、pnpm 12.11.2；冻结安装、完整 `pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 通过。使用 `npm version 0.5.23 --no-git-tag-version` 更新版本；结构化比较确认 package.json 只改版本，锁文件无新增差异。
- `pnpm exec vitest run --maxWorkers=1`：265 文件通过、1 文件跳过；2741 项通过、14 项跳过，耗时 269.35 秒。`pnpm test:cli`：175 项通过、0 失败。
- 日志 `/tmp/purplemux-v0.5.23-{install,lint,types,unit,cli,build}.log`。没有升级本机安装或重启服务；未执行浏览器或桌面实机验收。

## 发布与正式包

- 发布提交 `e41848514eb39bfe6147a0b15377806c6ca4fde1`；附注标签对象 `31826be949c1d9675226f5e3c7bced17954e38c6` 解引用到发布提交。
- [Actions 47989633181](https://github.com/stirp/purplemux-improved/actions/runs/47989633181) 的 check、publish-npm、github-release 均成功；远端单元测试 2733 项通过、15 项跳过，CLI 测试 175 项通过。
- [GitHub Release v0.5.23](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.23) 已公开，非草稿、非预发布。npm 发布携带 provenance，接受请求后等待索引同步，未重复发布。
- npm 官方 registry 与本机默认镜像的 latest 均为 0.5.23，官方 gitHead 与发布提交一致；正式包从官方源下载，SHA-512 与官方 dist.integrity 一致，共 1315 项。必要文件、Node 要求、依赖分类、两个 CLI 的 `--help` 与离线 `skill` 检查通过，子路径解析器包含在服务 bundle 中。
- 正式包 `/tmp/purplemux-v0.5.23-npmjs/purplemux-improved-0.5.23.tgz`，验证脚本 `/tmp/purplemux-v0.5.23-verify-package.py`。未执行浏览器或桌面实机验收，未升级本机安装、未重启服务；CLI 和包验证不等于上述验收。
