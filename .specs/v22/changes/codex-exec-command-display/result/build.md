# 实施记录

`src/lib/session-parser-codex.ts` 从完成事件读取实际命令、输出、耗时和退出状态。同轮内同一执行 ID 优先采用 `item_completed.CommandExecution`。批量读取时在旧记录的位置升级卡片，保留原始分页偏移。分批推送时 `src/hooks/use-timeline.ts` 在当前轮次查找同一执行并更新原卡片。`src/lib/timeline-tool-groups.ts` 使用显式父调用 ID 折叠同组脚本。命令卡片拥有独立的结果关联键。日志缺少父调用 ID 时，脚本与命令分别可见。

`src/components/features/timeline/tool-group-item.tsx` 按实际调用显示数量，展开原文时才挂载外层脚本和结果。实现依据见 [规格](../spec.md)。
