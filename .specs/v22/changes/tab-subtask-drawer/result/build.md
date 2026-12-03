# 实施记录

- `pane-tab-item.tsx` 与 `mobile-workspace-tab-bar.tsx` 共用 `tab-subtask-drawer.tsx`。入口根据标签的运行时会话身份或已保存身份打开右侧面板。
- `api/timeline/children.ts` 与 `session-children.ts` 按项目目录和父会话返回子任务。Claude 使用原生代理日志及可选元数据。Codex 复用原生列表的关系解析、扫描窗口及隐藏记录。
- 面板打开时每五秒查询任务列表。所选日志更新时间变化时刷新最新页。阅读较早页面时暂停自动替换历史，手动刷新恢复跟随。
- `session-parser.ts` 在独立代理日志中解析逐条消息和工具活动。`child-session-history.tsx` 根据时间线接口的分页标记追加 Claude 的较早记录或替换 Codex 的累计页面。

## 评审修正

- `api/timeline/entries.ts` 以 JSON 返回读取错误。抽屉保留已加载页并提供手动刷新。
- `session-children.ts` 合并原生隐藏列表和工作流删除键。根据已验证的 Claude 父日志路径或 Codex 日志头定位项目，并支持 Claude 工作流子目录。Codex 关系扫描使用独立的日志头缓存。
- 标签入口优先使用匹配当前身份的日志，退回到标签元数据中的 cwd。同一提供方和父 ID 共用抽屉实例。列表暂时失去选中项时暂停读取，保留已挂载的阅读视图。
- 所有基于文件的 Claude 消息读取器共用子代理判断。选择器在翻阅旧页后仍能响应重连。
