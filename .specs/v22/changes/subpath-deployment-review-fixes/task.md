# 任务

- [x] 定位 PR #100 审查提出的 5 处子路径部署问题，先编写增量规格。
- [x] 运行期 basePath 改为从实际运行的构建产物读取（安装目录 / asar.unpacked）。
- [x] 自定义服务端与 Next 侧共享同一个已构建前缀。
- [x] 统一带前缀上传图片的识别：消息匹配与附件草稿恢复。
- [x] 预览 CSP 使用与预览地址相同的构建前缀。
- [x] 锁文件健康检查与 `pmuxi` CLI 适配子路径前缀。
- [x] 运行时 shim 不再改写跨域地址；`withBase()` 不处理协议相对与绝对地址。
- [x] Electron 窗口地址与健康检查适配子路径前缀。
- [x] 补充单元测试并运行类型检查、ESLint 与相关测试，记录验证结果。
- [x] 浏览器实测发现 WebSocket 地址漏加前缀（`ws:` origin 与 `http:` origin 不同），
      修复同源判断并补回归测试。
- [x] 浏览器实测发现终端 `FontFace` 字体地址漏加前缀导致 404，
      改用 `withBase()` 构造字体地址。
- [x] 执行完整 `pnpm build`，按 npm 包布局真实部署子路径实例，
      用 Playwright 验证子路径部署与根路径部署两种场景。
- [x] 补齐反向代理形态验证：确认 WebSocket 必须带 basePath 前缀，
      并更正第二轮把失败归因为「401」的因果描述。
- [x] 将本需求规格纳入版本跟踪并随实现一起提交。
- [x] CI 暴露 service worker 回归：`new URL` 在 `node:vm` 沙箱里不存在，
      改为用注册作用域做字符串拼接；该失败在 PR #100 上已存在，本分支予以修复。
- [x] 补充子路径作用域的 service worker 回归用例与真实浏览器验证。
- [x] 核实 PR #101 上的代码评审意见（10 项重要 + 5 项次要 + 6 条行内评论），
      逐条对照当前源码确认全部为真实缺陷，并写入本需求规格（问题 12–20）。
- [x] 修复 `server.ts` 生产 `/_next/*` WS 升级绕过 `verifyWebSocketAuth` 的安全回归，
      删除该分支使 `startProd` 与 `origin/main` 行为一致。
- [x] 修复 hook 脚本（`status-hook.sh` / `codex-hook.sh` / `question-hook.sh` / statusline）
      与 Service Worker `importScripts` 使用根绝对 URL 的问题。
- [x] 修复跨前缀草稿与图片地址丢失：新增 `uploadImageUrlFromAnyPrefix()`，
      旧前缀与根路径草稿均可恢复，且不把相似前缀误判为上传地址。
- [x] 修复健康探测的三处不对称：`lock.ts`、`electron/main.ts`、`electron/server-launcher.ts`
      统一按「自身前缀 + 持久化前缀 + 根路径」三个候选探测。
- [x] 修复健康探测超时导致的重试链双重推进（`settled` 标志）。
- [x] 修复 `electron/main.ts` 的 `assertDesktopIdle` / `app-update-preferences.ts`
      / `resolveCurrentUrl` 兜底地址漏加前缀，以及 `file-preview.tsx` 返回链接未包 `withBase()`。
- [x] 修复非 URL 安全 basePath（`isUrlSafeBasePath()` 校验 + `stripBase` 编码形态兜底）。
- [x] 修复次要项：配置 JSON 解析错误告警、`tools-required` 编码空格深链、
      启动横幅前缀、fetch shim 绝对同源 URL、`readBasePath()` dev 守卫。
- [x] 补充本轮回归测试（hook 脚本功能测试、Codex launcher 子路径、
      basePath URL 安全校验、跨前缀草稿用例）并通过类型检查、ESLint 与测试。
