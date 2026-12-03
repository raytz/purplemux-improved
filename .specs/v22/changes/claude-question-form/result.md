# 实施

基于[本次规格](./spec.md)，在 `src/components/features/timeline/claude-question-form.tsx` 实现整组答题卡。`src/lib/claude-question-result.ts` 统一历史与实时结果的合并，按题目恢复答案、备注和原生聊天回复。

`src/lib/hook-settings.ts` 为新启动的 Claude 注册 AskUserQuestion 专用 PermissionRequest hook。`src/pages/api/claude/question.ts` 复用运行快照匹配题组，在网页请求中校验工作区、Tab 和会话。`src/lib/claude-question-bridge.ts` 只接受活动调用的一次答复。讨论通过原生权限反馈将用户文字送回当前对话。终端可同时作答，旧会话可从卡片切换到原生问卷。

# 验证

- `pnpm view @anthropic-ai/claude-code dist-tags.latest` 与 `claude --version` 于 2026-12-02 均返回 2.1.334。
- 运行 `pnpm exec vitest run`，限定 `claude-question-bridge`、`claude-question-form`、`session-parser-claude`、`pending-user-questions`、`async-question-answers`、`input-queue-api` 六个测试文件，48 项通过。覆盖多选加自定义答案、逐题备注、空白和缺题、失败重试、跨会话与重复提交、讨论、取消及历史映射。
- 在隔离临时目录启动真实 Claude Code 交互式 PTY，本地模型替身发出工具调用。原生界面与 PermissionRequest 同时出现，实际桥接代码从 JSONL 定位调用并返回回答。后续模型请求分别收到答案与备注、未答题时发送的讨论文字。
- 在 Electron Chromium 中加载实际组件、中文语言包与构建产物样式。分别在 1200px 与 390px 宽度勾选、输入、提交两题，检查提交正文一致及页面宽度。浏览器测试使用模拟提交接口，宽屏与窄屏均通过。移动覆盖范围为 Chromium 窄视口，字体使用系统回退。
- 完整 `pnpm exec tsc --noEmit`、改动 TypeScript 文件的 ESLint、`pnpm build` 和 `git diff --check` 均通过。

## 2026-12-03 审查修正

- 第 1、7、10、13 项。核对本机 Claude Code 2.1.334 的校验器，题目原文须唯一。重复、纯空白或超过四题的调用在注册前即返回原生处理，卡片显示终端入口。空题组直接跳过。合法题目保留原始空白，以匹配原生答案键。
- 第 2、6 项。带 `agent_id` 的根日志可接入。使用已认证 hook 中的调用 ID 可覆盖日志行超出 128 KiB 尾部窗口的场景。缺少 ID 时强制刷新，最多等待 12 秒，仅绑定唯一待答题组。独立子代理日志由对应原生交互处理。
- 第 3、9、11 项。可见卡片在连接失败后继续退避重试，单次连接和提交的超时均为 10 秒。按会话、调用和规范化请求摘要保存最近 256 条回执，有效期五分钟。响应丢失后重发相同答复返回成功，过期会话返回冲突。组件区分请求进行中、答复已送达和终端回退。
- 第 4、5、8、12、14、15 项。错误卡片使用最多 500 字符的摘要，数字零可正常回放。表单使用 React Hook Form 和 Zod，选项与文本合成后同服务端校验长度，非法步长回退到 `any`。桥接用例各自使用独立调用 ID，并在测试结束时释放请求。
- 本次实际运行七个相关测试文件，共 60 项通过。完整 TypeScript 检查、改动文件 ESLint、生产构建通过。Electron Chromium 在 1200px 和 390px 窗口均成功提交两题，页面无横向溢出。真实 Claude CLI 配本地模型替身分别收到答案与备注、讨论消息。

## 旧会话回放复核

新增五项回归用例。修改前，空映射、仅含未知类型的映射、多题卡片显示整组摘要三项失败，仅含备注或讨论回复的两项通过。

`claude-question-result.ts` 在没有可显示的答案、备注和讨论回复时复用原有摘要。`claude-question-form.tsx` 在多题下方显示一次整组摘要。

重新运行上述七个测试文件，65 项全部通过。`pnpm exec tsc --noEmit`、四个改动 TypeScript 文件的 ESLint 和 `pnpm build` 均通过。本轮回放验证使用 JSONL 样例和 jsdom 组件测试。
