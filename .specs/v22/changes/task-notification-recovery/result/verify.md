# 验证记录

- `pnpm exec vitest run` 指定 `notification-center`、`question-notification`、`question-native-notification`、`content-header-interaction`、`header-space`、`session-workspace-navigation`、`workspace-expansion-navigation` 和 `pwa` 测试文件，64 个用例通过。
- 入口和来源导航用例覆盖问题回答后打开记录、Tab 被复用、导航失败后保留记录并重试、不同轮次分开保存。既有导航用例验证实际布局请求和会话恢复参数。
- 独立配置的无头 Firefox 加载真实通知中心组件与 Service Worker。在同一站点并发写入 105 条，再次写入最新一条后刷新，确认仅有最近 100 条、顺序正确且正文保留。点击铃铛与记录后，测试导航接收保存的来源会话 ID。
- `pnpm exec tsc --noEmit`、改动 TypeScript/JavaScript 文件的 ESLint 和 `pnpm build` 通过。
- Firefox 使用隔离的组件测试页面。Electron 系统通知和移动设备后台推送的实机投递尚未验证。

## 本次审查回归

- 重新运行上列八组测试及 `question-status-poll`、`notification-worker`，共 77 个用例通过。新增覆盖已缓存问题、轮询前的问题、普通权限和完成推送的实际载荷、空身份拒绝导航、本地化记录优先及存储读取失败提示。
- 本次独立 Firefox 配置故意让 `/notification-history.js` 返回 404，实际观察到 Service Worker 进入激活阶段。自动化测试另行执行该故障下的推送与点击处理器，验证显示通知并打开窗口。
- 完整 TypeScript 检查、本次改动文件的 ESLint 和生产构建 `pnpm build` 通过。

## PR #107

重新运行通知中心、两种问题提醒、状态轮询、Service Worker 和会话导航六个测试文件，57 个用例通过。多目录工作区的后台 Tab 快照、实时目录变更、Web Push 目录和恢复请求均有断言。来源目录未知时，测试验证已有匹配会话可打开，缺少匹配会话时仅查询布局。`pnpm exec tsc --noEmit` 和改动文件 ESLint 通过。本次未执行浏览器或实机测试。

生产构建 `pnpm build` 通过。
