---
page: release-v0-5-24
title: 通过 GitHub Tag 发布 v0.5.24
status: DETAILED
created: 2026-12-08
depends_on:
  - ../release-v0-5-23/spec.md
  - ../duplicate-message-on-send/spec.md
  - ../../../v21/features/release-metadata/spec.md
---

# 通过 GitHub Tag 发布 v0.5.24

用户要求发布新版本。基于远端 main 发布补丁版，包含 Codex 状态栏识别修复，并处理发布前检查发现的 CI 失败及输入区安全边界。结构化输入仍为调研规格，未实现。

- 使用 `npm version 0.5.24 --no-git-tag-version`，不覆盖已发布版本或移动标签。
- 修复临时探针后执行冻结安装、完整 lint、TypeScript、测试和构建；验证 GitHub Actions 的 check、npm 发布及 GitHub Release。
- 正式包从 npm 官方源下载，核对版本、gitHead、完整性和 CLI；如实记录未执行的实机验证。
