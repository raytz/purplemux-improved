# 实施记录

- `public/notification-history.js` 为页面和 Service Worker 提供同一套 IndexedDB 事务。每次写入按事件身份去重，并将历史限制在最近 100 条。
- `src/hooks/use-notification-history.ts` 在提醒时保存内容和会话身份，在面板打开时读取快照。浏览器持久化不可用时，本页面保留内存记录并在面板中提示。
- `src/components/features/workspace/notification-center.tsx` 在桌面内容顶栏与移动顶栏共用同一入口。匹配在线会话时直接聚焦，原标签关闭或被复用时按提供方和会话 ID 复用既有恢复流程。
- 已保存内容依附当前设备的浏览器配置。历史从升级后收到的通知开始累积。

## 审查修正

- 问题推送与页面使用同一个工具调用 ID。存在多个待回答问题时，一次推送关联最近的问题。轮询尚未更新时读取当前会话的 JSONL 快照，普通权限提醒使用钩子标识。
- 来源会话 ID 为空时提示无法定位。页面内存副本优先显示本地化文案，持久化读取失败时仍可查看本页收到的记录。
- 历史脚本成为 Service Worker 的可选依赖。应用与测试采用同一 `@public/*` 别名。

## PR #107

页面通知优先读取来源 Tab 的实时目录，再按工作区和 Tab ID 从缓存布局中读取目录。Web Push 通过 `getSessionCwd` 获取来源 tmux 会话的目录。对于缺少来源目录的记录，通知中心仅查找已打开的目标会话。
