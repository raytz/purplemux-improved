---
page: release-v0-5-22
title: 通过 GitHub Tag 发布 v0.5.22
status: DETAILED
created: 2026-12-07
updated: 2026-12-07
depends_on:
  - ../release-v0-5-21/spec.md
  - ../duplicate-message-on-send/spec.md
  - ../transcript-task-notifications/spec.md
---

# 通过 GitHub Tag 发布 v0.5.22

## 用户需求与范围

用户要求有新代码时发布。main 在 0.5.21 后合入 PR #110 移动端 Codex 输入就绪与首条消息修复，以及 PR #111 Claude 会话通知协议渲染、多命令解析与日报预览修复。当前正式版本为 0.5.21，发布补丁版 0.5.22。

## 发布约定

- 使用 `npm version 0.5.22 --no-git-tag-version` 更新版本；验证后提交版本与本需求规格，创建附注标签并推送 GitHub。
- 继承 Node 24、冻结安装、完整静态检查、单 worker 单元测试与 CLI 测试，以及 GitHub Actions 的 check → publish-npm → github-release、OIDC/provenance 和暂停 Electron 自动发布约定。
- 不覆盖已发布版本、不移动已发布标签、不强制推送；不升级本机安装、不重启现有服务。
- 核验正式包完整性、必要文件、两个 CLI 和离线 Skill，区分官方包和本地包、自动化及实机检查。

## 验收标准

1. package.json 只改变版本，锁文件无发布引起的变更，本规格随发布提交被 Git 跟踪。
2. 冻结安装、完整 ESLint、TypeScript、单元及 CLI 测试通过。
3. 标签指向发布提交，远端工作流成功，GitHub Release 公开且非预发布；npm latest、版本及 gitHead 一致。
4. 从 registry 获取的正式包 SHA-512 与官方元数据一致，必要文件和 CLI 检查通过；记录实际验证及未执行项。
