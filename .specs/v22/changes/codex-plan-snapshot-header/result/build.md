# 实施

`src/components/features/timeline/task-progress-item.tsx` 从已有 Codex 快照的步骤状态计算完成数，在步骤列表上方渲染标题。历史回放和实时记录共用此组件。

评审修正将标签改为普通文本，为空白和重复任务 ID 分配唯一键。直接调用与脚本调用共用计划回执处理，成功回执在解析阶段消费，失败回执保留用于任务汇总。
