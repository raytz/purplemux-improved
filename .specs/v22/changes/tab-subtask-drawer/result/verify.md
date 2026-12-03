# 验证记录

| 规格验收项 | 本次检查 | 结果 |
| --- | --- | --- |
| 标签入口、选择和返回 | `pane-tab-item-title.test.ts` 使用实际桌面标签与 Sheet 组件，验证按需请求、选择、返回、关闭及原标签标题 | 通过 |
| 会话归属和记录发现 | `session-children.test.ts` 验证父目录、元数据缺失、符号链接、无效 ID、Codex 隐藏和循环关系 | 通过 |
| 最新进展 | 本机原生 Claude 会话发现 7 个子代理，选中日志读出 29 条记录，包含用户消息、思考、工具调用、工具结果和助手消息。`child-session-history.test.ts` 验证更新时间变化后重新读取 | 通过 |
| 历史翻阅和失败处理 | 验证 Claude 同行多事件的字节分页、旧页追加、阅读旧页时保留内容，以及原 Codex 锚点、失败重试、切换后迟到响应 | 通过 |
| 应用兼容 | `pnpm exec vitest run` 分组执行上述三个测试文件及 `codex-session-list`、`new-tab-sessions`、`session-parser-claude`、`session-parser-codex` 回归 | 7 个文件共 85 项通过 |
| 静态检查与构建 | `pnpm exec tsc --noEmit`、改动 TS/TSX 文件的 `pnpm exec eslint`、`pnpm build` | 通过 |

前期借用主工作树依赖的 Webpack 尝试失败，随后改用本工作树内的依赖和项目默认构建脚本，正式生产构建成功。桌面交互在 jsdom 验证，移动端完成组件接线与类型检查。实际浏览器动画、手机触屏操作和新启动的 `/code-review` 运行未作端到端验收。

## 本次评审修正验证

- `pnpm exec vitest run` 执行前述 7 个文件及 `timeline-entries-errors.test.ts`、`new-tab-picker.test.ts`、`timeline-turn-pagination.test.ts`，共 10 个文件、125 项通过。新增覆盖 404/403/500 JSON、仅在工作流中删除的父子会话、嵌套 Claude 侧链、斜杠消息、标签入口与历史路径优先级。
- 用本机真实 Claude 父日志和故意不匹配的 cwd 调用 `listSessionChildren`，发现 17 个代理，其中选中的工作流代理成功解析 3 条时间线记录。
- 完整 `pnpm exec tsc --noEmit`、改动 TS/TSX 的 ESLint、`pnpm build` 均通过。检查中修正了测试请求桩的 TypeScript 类型，随后重新运行对应测试及 ESLint，通过 3 项。
- 性能验证限于读取路径检查。Codex 仍枚举既有时间窗口内的文件，Claude 仍轮询该父会话的代理目录。本次没有测量大目录耗时，交互验证环境为 jsdom。
