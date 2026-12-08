# v0.5.24 发布记录

- 发布基线：远端 main `64e4a633dde4f3b70bc1abdc895a889f46d9bb34`；npm latest 和 GitHub Release 均为 0.5.23。
- 基线 CI 失败：临时探针写入不存在的 `/tmp/pmux-review-probe/out2.txt`。探针还暴露输入状态误判，修正过程见[防重复需求](../duplicate-message-on-send/spec.md)验收 20。
- Node v24.14.1、pnpm 12.11.2；冻结安装、完整 lint 和 TypeScript 通过；输入检测与队列相关 96 项测试通过。
- 首次完整 `pnpm test` 与 lint、类型检查并行运行：2753 项通过、14 项跳过，`terminal-keys-ui` 的触摸测试在 5 秒超时，CLI 阶段未执行。单 worker 重跑全部单元测试 2754 项通过、14 项跳过；CLI 测试 175 项通过。之后补充一个 Context 伪装边界，最终代码相关 97 项测试、完整 TypeScript 和改动文件 ESLint 通过；最终提交仍由 GitHub Actions 执行完整测试。
- 最终代码生产构建成功，`git diff --check` 通过；版本变更仅涉及 package.json。提交前尚未创建标签或发布。
