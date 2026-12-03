---
page: codex-plan-snapshot-header
title: Codex 计划卡片标题和完成数
status: DETAILED
depends_on:
  - ../../../v20/features/agent-progress/spec.md
---

# Codex 计划卡片标题和完成数

用户对照终端截图，要求在 Chat 的 Codex 计划步骤上方补齐 `Updated Plan` 标题和进度。

在既有任务快照展示上增加以下验收条件。

1. Codex 计划卡片在步骤列表前显示与终端一致的 `Updated Plan · N/M complete`。分子为当前快照中状态为 `completed` 的步骤数，分母为该快照的步骤总数。
2. 各次更新独立计数，空计划显示 `0/0 complete`，从历史重新打开时可还原当时进度。
3. 此标题仅用于 Codex 计划快照。步骤顺序、Claude 任务展示和任务数据沿用现有约定。
4. 快照标签作为普通文本参与阅读顺序。空白任务 ID 使用稳定的替代值，步骤可独立显示。计划成功回执在解析阶段消费，失败回执可用于识别无效的计划更新。
