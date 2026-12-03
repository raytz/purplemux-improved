# 实施

`src/components/features/settings/app-update-settings.tsx` 将系统设置中的升级说明和操作区纵向排列。按钮组依实际宽度换行。

# 验证

使用 Electron Chromium、实际组件、中文词条与模拟新版状态测量布局。931px 视口中取 500px 内容宽度，说明占满 500px，四个按钮位于下方同一行。390px 视口中取 342px 内容宽度，说明占满 342px，四个按钮排成两行且均处于容器边界内。

`pnpm exec vitest run tests/unit/lib/app-update-ui.test.ts` 通过 26 项。`pnpm exec tsc --noEmit` 和组件 ESLint 均通过。
