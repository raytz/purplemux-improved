# v0.5.18 实施与验证记录

## 实施

- 发布前 main：`279c01386618072db2bed593959592bc2cefc5d7`，与 origin/main 一致，工作区干净。
- npm latest、GitHub 最新 Release 和包版本均为 0.5.17；包含子任务抽屉、Codex 展示及大差异提交信息生成修复。
- 复用发布流程和包布局（KISS/DRY），不新增产品行为或依赖（YAGNI）。

## 验证

- 本机 Node v24.14.1、pnpm 12.11.2。`npm version 0.5.18 --no-git-tag-version` 更新版本；结构化比较确认 package.json 仅版本变化、锁文件未变。
- 完整 `pnpm lint`、`pnpm tsc --noEmit` 均退出 0。
- `pnpm exec vitest run --maxWorkers=1`：253 文件通过、2 文件跳过，2562 项通过、14 项跳过，退出 0，耗时 259.17 秒。
- `pnpm test:cli`：160 项通过、0 失败，退出 0。
- 本地日志 `/tmp/purplemux-v0.5.18-{lint,types,unit,cli}.log`；规格链接与差异格式检查通过，推送前远端 main 为 `279c0138`、目标标签不存在。


## 远端发布

- 发布提交 `de9d599c8468410294a3badcb32a05aa228e12ca`；附注标签对象 `2fcc8335da213028ce495e1af766760934b8f071`，远端解引用为发布提交。
- [Actions 47190444244](https://github.com/stirp/purplemux-improved/actions/runs/47190444244)：check、publish-npm、github-release 均成功。
- 远端单元测试 2554 项通过、15 项跳过；CLI 测试 160 项通过、0 失败。冻结安装、静态检查、标签校验、构建及 provenance 发布成功。
- npm 于 2026-12-03 20:00:41 UTC 返回 HTTP 202；registry 正式公开时间为 2026-12-03 20:04:54.532 UTC（北京时间 12 月 4 日 04:04:54）。
- [GitHub Release v0.5.18](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.18) 于 2026-12-03 20:00:57 UTC 公开，非草稿、非预发布。
- 远端日志 `/tmp/purplemux-v0.5.18-ci-{check,publish}.log`。

## 正式包与限制

- 官方 registry 的 version、latest 均为 0.5.18，gitHead 与发布提交一致。
- 正式 tarball 下载成功，SHA-512 与 dist.integrity 一致；包含 1307 个条目，未发现 `.env*` 文件。
- package.json、LICENSE、两个 CLI、server-supervisor、process-lifecycle、autostart、离线 Skill、dist/server.js、standalone/server.js 和 tmux.conf 均存在。
- Node >=24、两个 bin、Koffi 2.15.2 符合约定；生产 dependencies 不含 electron-updater 或 lodash.isequal。
- 两个 CLI 的 `--help` 与 `skill` 共 4 项检查退出 0 且无 stderr，Skill 输出与随包文件逐字节一致；使用测试端口和 token，不连接用户服务。
- 验证脚本 `/tmp/purplemux-v0.5.18-verify.py`，结果 `/tmp/purplemux-v0.5.18-verification.json`，正式包 `/tmp/purplemux-improved-0.5.18.tgz`。
- registry 等待期间遇到临时连接失败，重试后成功；未重复发布或移动标签。
- 文档链接和 `git diff --check` 通过，最终记录单独提交至 main；发布标签保持不动。
- 未执行完整全局安装、浏览器或桌面实机验证；包和 CLI 验证不代表这些验收。
