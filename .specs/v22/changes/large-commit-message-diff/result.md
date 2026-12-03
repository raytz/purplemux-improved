# 实施与验证

## 实施

- `src/lib/git-diff-evidence.ts`：流式读取 Git 差异，使用 UTF-8 增量解码，至多保留 60,000 个 UTF-16 字符；持续消费后续输出，等待 Git 退出并检查结果，stderr 也有界。保留 15 秒 Git 超时。
- `src/lib/git-commit.ts`：将差异读取替换为有界证据，沿用文件列表上限、截断标记、提示词和快照流程；不修改提交、暂存或发布行为。
- `tests/unit/lib/git-commit-large-diff.test.ts`：在隔离的空仓库中覆盖真实大差异、文件数、编码、Git 失败与索引保护；AI 使用测试替身，没有执行 Git 提交。

## 有界 diff 初次验证

| 检查 | 结果 |
| --- | --- |
| 大差异、提交 API、请求处理及提示词相关 Vitest | 4 个文件，24 项通过 |
| 大差异回归 | 206 个文件、单个文本文件超过 9 MiB：原 8 MiB `execFile` 读取报 `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`，有界读取成功，AI 接收 60,000 字符、200 个文件且截断标记为 true |
| 文件数单独超限 | 201 个小文件、diff 不超过字符上限时仍标记截断 |
| 编码和 Git 失败 | 中文/emoji 差异前缀与完整 Git diff 一致；无效 Git 对象报错，不将其视为成功 |
| 真实索引 | 在隔离仓库保留已暂存与工作区不同内容；生成前后索引字节和 Git 状态保持一致 |
| `pnpm exec tsc --noEmit`、改动文件 ESLint | 通过 |
| `pnpm build` | 通过 |
| `git diff --check` | 通过 |

截图来自另一台主机，未读取其会话工作树或测量真实 diff，不能证明现场具体由哪一次 Git 调用触发。没有调用真实 AI、重启运行中的服务或执行浏览器实机验收。仓库中既有完整提交测试会创建 Git 提交；本轮遵照用户不执行提交的要求，未运行该文件，改用不创建提交的真实 Git 隔离测试和 API 回归。

## 超限会话摘要

提交生成接口将当前 tmux 会话名传给按需读取函数。`src/lib/git-commit-conversation.ts` 按标签页、provider、会话 ID 和实际文件路径校验绑定，逐行读取开始时的 JSONL 快照，提取用户文本并分配 24,000 个码元的预算。`src/lib/git-commit.ts` 按文件数和字符数选择证据，超过文件数上限且取得会话文字时可以跳过读取 diff。AI 只处理一次证据，按既有格式返回可编辑文案。

- `pnpm exec vitest run` 指定 `git-commit-conversation`、`git-commit-large-diff`、`git-commit-api`、`git-commit-request`、`git-generation-prompts` 五个测试文件，32 项通过。以真实 Git 和临时会话文件验证两种独立超限、同时恰好达到上限、读取失败回退、角色筛选、绑定不符、最早上下文、最近五条、emoji 截断及总长度。
- `pnpm exec tsc --noEmit`、改动文件 ESLint、`pnpm build` 和 `git diff --check` 通过。会话内容仅发给测试替身，本次没有使用用户的真实历史或调用真实模型。

## 软链及截断审查回归

- 在临时家目录创建真实符号链接，移除 `path-validation` 替身。旧实现读取绑定的 Claude、Codex 会话均返回空串，两项回归测试先失败。修复后使用当前 provider 的物理根校验 JSONL，两个会话均返回预期文字，指向同前缀兄弟目录的文件被拒绝。
- 真实 Git 文本让 emoji 的高代理落在第 60,000 个码元上，验证截断结果为 59,999 个完整码元。旧缓冲溢出的复现子进程现在启动后立即校验 rejection。
- Claude 命令测试覆盖 `/model`、带参数命令及本地输出排除。未闭合协议标签的清理按标签类型跳过已确认不存在的闭合标签。长会话继续逐行读取，以保留最早上下文及最近五条用户消息。生成提示统一描述提交证据超限。
- 提交生成、会话解析及时间线分页相关 Vitest 共 107 项通过，完整 TypeScript、改动文件 ESLint、差异格式检查和生产构建均通过。本次生成测试使用模型替身。
