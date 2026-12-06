---
page: release-v0-5-20
title: 本地升级并通过 GitHub Tag 发布 v0.5.20
status: DETAILED
created: 2026-12-07
updated: 2026-12-07
depends_on:
  - ../release-v0-5-19/spec.md
  - ../duplicate-message-on-send/spec.md
  - ../auto-upgrade-detection/spec.md
---

# 本地升级并通过 GitHub Tag 发布 v0.5.20

## 需求及范围

用户要求准备并发布新版本，发布前先本地升级。基于已合并的 main，包含 PR #108 的 Codex 输入区识别和队列回执修复，发布补丁版本 0.5.20。

## 行为约定

- 使用 `npm version 0.5.20 --no-git-tag-version` 更新版本；从同一源码构建本地安装包，先升级本机全局安装并核验，随后创建附注标签并推送发布。
- 已运行服务位于独立更新目录；不重启服务，不修改活动更新指针，避免中断任务。全局安装更新不代表当前进程已切换版本。
- 继承发布基线的 Node 24、冻结安装、完整静态检查、单元及 CLI 测试，沿用 GitHub Actions 的 check → publish-npm → github-release、OIDC/provenance 和暂停 Electron 自动发布约定。
- 不覆盖已发布版本、不移动已发布标签、不强制推送；使用实际结果区分本地构建安装、运行服务及官方包。

## 验收标准

1. package.json 除版本外不变，锁文件无新增变更，本规格随发布提交被 Git 跟踪。
2. 本地生产构建和全局安装成功，两个 CLI 与安装包版本可核验；不重启当前服务。
3. 完整 ESLint、TypeScript、单 worker 单元测试与 CLI 测试通过。
4. 标签指向发布提交，Actions 成功，GitHub Release 公开且非预发布；npm latest、版本、gitHead 和正式 tarball 校验一致。
5. 记录实际验证结果与限制，不将 CLI 检查等同于浏览器或桌面实机验收。
