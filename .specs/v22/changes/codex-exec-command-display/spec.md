---
page: codex-exec-command-display
title: Codex 工具组展示实际执行的命令
status: DETAILED
depends_on:
  - ../../../v19/features/codex-jsonl-parser/spec.md
  - ../../../v19/features/codex-timeline-integration/spec.md
  - ../tool-result-rendering-fallback/spec.md
---

# Codex 工具组展示实际执行的命令

用户反馈 srp-desktop 的 Codex Chat 展开工具组后只看到 `exec`、JavaScript 和 `Script completed`。现场对应的 JSONL 在外层调用与结果之间记录了 `item_completed.CommandExecution`。

在 v19 命令流和 v22 工具结果展示的基础上，增加以下验收条件。

1. 对这类完成事件，工具组展示实际 shell 命令、正文和成功或失败状态。复合命令保留完整命令行，多行输出保留换行并沿用命令流预览上限。
2. 同组中能定位外层 `exec` 时，按实际执行的命令数计数。脚本和外层结果在展开原文后可查。没有命令事件或归属不明确时保留通用工具卡片。
3. 单独的命令完成事件也能展示。历史回放和分批追加得到一致的卡片，保留已有的计划解析和旧命令流展示。
4. 以事件的显式父调用 ID 关联同组包装脚本，允许乱序和空脚本。缺少父 ID 时保留独立卡片。命令 ID 与脚本 ID 相同也要分别显示正确的结果。
5. 同轮两代事件重复记录同一执行 ID 时展示一张命令卡片。shell 带额外参数时展示完整命令。空命令保留执行痕迹，超时、中断或缺乏成功依据时按异常展示。
6. 外层脚本等待结果时分组显示运行中。已有组收到新的运行中调用时展开，用户可手动收起。脚本展开入口使用各语言的专用说明。
7. 同轮同一执行的两种完成事件按任意顺序到达，均以 `item_completed.CommandExecution` 生成最终卡片，保留多行输出、状态及父调用关系。旧事件可先展示，完整事件到达后在原位置更新。历史回放与分批推送均只保留一张卡片。
