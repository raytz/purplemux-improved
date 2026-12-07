---
page: release-v0-5-21
title: 通过 GitHub Tag 发布 v0.5.21
status: DETAILED
created: 2026-12-07
updated: 2026-12-07
depends_on:
  - ../release-v0-5-20/spec.md
  - ../subpath-deployment-review-fixes/spec.md
---

# 通过 GitHub Tag 发布 v0.5.21

## 用户需求与范围

用户要求发布最新代码。当前 main 包含 PR #101 的子路径部署和审查修复；npm latest 和 GitHub Release 为 0.5.20，计划发布补丁版本 0.5.21。

## 发布约定

- 使用 `npm version 0.5.21 --no-git-tag-version` 更新版本，检查后提交版本和本需求规格，创建附注标签并推送至 GitHub；继承 Node 24、冻结依赖、check → publish-npm → github-release、OIDC/provenance 与暂停 Electron 自动发布的约定。
- 保持未跟踪的本地 `.f12-tmp/` 目录不变、不纳入发布；检查时仅在必要时排除该本地临时构建目录，记录实际命令。
- 本次不升级本机安装或重启服务；不覆盖已发布版本，不移动已发布标签，不强制推送。
- 核验生产包、两个 CLI 和新引入的子路径运行时依赖；发布结果独立记录。

## 验收标准

1. package.json 除版本外不变，锁文件不因发布变更；本规格随发布提交被 Git 跟踪。
2. Node 24 下冻结安装、完整 ESLint、TypeScript、单 worker 单元测试和 CLI 测试通过，生产构建及打包可用。
3. 标签指向发布提交；远端流水线成功，GitHub Release 公开、非预发布，npm latest、版本和 gitHead 一致。
4. 正式包完整性及必要文件、CLI 和子路径运行依赖验证通过；区分本地、远端及浏览器实机检查的结果和限制。
