---
page: subpath-deployment-review-fixes
title: 子路径部署审查问题修复
status: DETAILED
created: 2026-11-28
depends_on:
  - ../release-v0-5-16/spec.md
---

# 子路径部署审查问题修复

## 需求与范围

子路径部署（把服务挂到 `/purplemux` 这样的子路径）的实现已在 PR #100 合入，
代码审查发现 5 处问题。本需求修复这些问题，不改变子路径部署的整体形态：

- 配置文件仍是 `purplemux.config.json`（回退 `~/.purplemux/config.json`）里的 `basePath`；
- `next.config.ts` 仍把 `basePath` 固化进构建产物，并通过 `NEXT_PUBLIC_BASE_PATH` 暴露；
- 浏览器端仍由 `src/lib/base-path.ts` 的 `withBase()` 与运行时 shim 统一加前缀；
- 不改动子路径下的路由结构、鉴权方式与静态资源组织方式。

### 问题 1（P1）：运行期 basePath 必须来自实际运行的构建产物

`server.ts` 原先读 `process.cwd()/.next/required-server-files.json`。但：

- npm 包的 `package.json#files` 只发布 `.next/standalone/`，构建产物实际位于
  `<安装目录>/.next/standalone/.next/required-server-files.json`；
- 全局命令的 `cwd` 不一定是安装目录；
- Electron 下配置文件在 asar 内、standalone 产物在 asar.unpacked，两者目录不同。

读取失败会静默回退到运行配置，造成「构建时 `/purplemux`、启动配置为根路径」时
WebSocket 前缀与 Next 页面路由不一致。

### 问题 2（P1）：自定义服务端不能依赖 Next 的构建期内联

`src/lib/base-path.ts` 同时被 Next bundle 和独立 tsup 打包的服务端引用
（经 `uploads-store.ts` → `session-parser-codex.ts`）。
Next 的 `env` 内联只作用于 Next 自己构建的 bundle，独立 tsup 服务端拿不到，
进程环境里没有 `NEXT_PUBLIC_BASE_PATH` 时时间线生成的图片仍是根路径。

### 问题 3（P2）：带前缀的图片不参与消息标记剥离

`input-message-match.ts` 用 `url.startsWith('/api/uploads/')` 统计图片数量，
带前缀的 `/purplemux/api/uploads/...` 不被计入，正文的 `[Image #N]` 标记无法剥离，
导致图片身份一致时消息匹配仍返回 false。

### 问题 4（P2）：带前缀的缩略图被附件草稿恢复过滤掉

`attachment-draft.ts` 只接受以 `/api/uploads/` 开头的 thumbnail，
子路径下的新地址 `/purplemux/api/uploads/...` 会被过滤，刷新或重挂载后
未发送的图片附件消失。

### 问题 5（P2）：预览地址加前缀但预览 CSP 仍限制根路径

`session-files.ts` 的 `getSessionFileCsp` 只允许 `http(s)://host/api/session-files/`，
而预览链接已带前缀，HTML/SVG 预览按相对地址引用的同目录 CSS、图片、字体会
请求带前缀的资源，不匹配 CSP 路径而被浏览器阻止。

### 问题 6（P2）：本地工具与锁文件仍假设根路径

- `src/lib/lock.ts` 的健康检查请求 `/api/health`：子路径部署下该路径 404，
  已运行实例会被误判为「不是 purplemux」而错误抢占锁。
- `bin/cli.js`（`pmuxi`）请求 `/api/...`：子路径部署下全部 404，
  本地 CLI 完全不可用。

### 问题 7（P2）：运行时 shim 会改写跨域地址

`installBasePathShim()` 拦截页面上的所有 `fetch`/`WebSocket`/`EventSource`，
并对 URL 对象无条件改写 pathname。跨域请求（如 CDN）的 pathname 被加上
basePath 前缀后会请求到不存在的地址。`withBase()` 同样会把协议相对地址
（`//host/x`）误当作根相对路径处理。

### 问题 8（P2）：Electron 桌面端未适配子路径

`electron/main.ts` 的窗口地址与健康检查、`electron/server-launcher.ts` 的健康检查
都假设站点在根路径。子路径部署下窗口打开即 404，桌面端不可用。

### 问题 9（P1）：运行时 shim 的同源判断不认 WebSocket 协议

`installBasePathShim()` 用 `url.origin !== location.origin` 判断同源。
WebSocket URL 的 origin 协议是 `ws:`/`wss:`，与页面的 `http:`/`https:` 不同，
因此 `ws://host/api/status` 被误判为跨域而跳过加前缀。

后果取决于部署形态：

- **经反向代理**（basePath 部署的典型形态，反代只放行 `/<basePath>/*`）：
  浏览器请求未加前缀的 `/api/status`，反代直接 404，
  `/api/status`、`/api/sync`、`/api/timeline`、`/api/terminal` 全部不可用。
- **直连后端**：服务端 `stripBase()` 对不带前缀的路径原样返回，
  `WS_PATHS` 仍能命中，会话 Cookie 又是 `Path=/`，
  因此未加前缀的 WebSocket 反而能连通（HTTP 101）。

也就是说直连形态会掩盖这个缺陷，只有真实反代形态才会暴露。
WebSocket 地址必须带前缀。

### 问题 10（P2）：JS 侧动态加载的字体未加前缀

`src/styles/globals.css` 里的字体路径由 `scripts/post-build.js` 在构建后补前缀，
`src/pages/_document.tsx` 的 preload 也已用 `withBase()`。
但 `src/hooks/use-terminal.ts` 用 `new FontFace(... "url('/fonts/...')")` 动态加载字体，
该地址不经过 CSS 补丁，浏览器请求未加前缀的路径得到 404。
`FontFace.load()` 的 Promise 因此 reject，终端字体加载失败并抛出
「A network error occurred」。

### 问题 11（P1）：service worker 用 `new URL` 解析作用域，在受限沙箱里不可用

PR #100 把 `public/sw.js` 的通知图标从 `'/android-chrome-192x192.png'`
改为用 `new URL(..., self.registration.scope)` 解析，以便在子路径下带上前缀；
本次修复又把 `openWindow('/')` 改成同样的相对解析方式。

`URL` 是宿主（浏览器 / Node）提供的全局对象，不是 ECMAScript 内建。
`tests/unit/lib/notification-worker.test.ts` 把 `public/sw.js`
放进 `node:vm` 沙箱执行，只显式注入了 `Response`，
沙箱里 `typeof URL === 'undefined'`。
因此 `push` 事件处理函数一执行就抛 `ReferenceError: URL is not defined`，
该用例失败。

这不是测试环境问题，而是真实约束：service worker 代码不应依赖
在某些宿主上下文里可能不存在的全局对象。

## 验收标准

1. 生产运行时从实际运行的构建产物读取 basePath：覆盖「从其他 cwd 启动的安装包」
   与「构建时 `/purplemux`、启动配置为根路径」两个场景；找不到构建产物时明确告警。
   开发期不引用上一次构建的产物。
2. 自定义服务端与 Next 侧使用同一个已构建前缀：时间线初始化与增量生成的图片地址
   与浏览器端一致。
3. 带前缀的图片参与 `[Image #N]` 标记剥离：覆盖带图回执、纯图片与 pending 合并场景，
   根路径部署行为不变。
4. 附件草稿恢复兼容当前 basePath 与此前保存的根路径草稿；非上传图片的缩略图仍被拒绝。
5. 预览 CSP 使用与预览地址相同的构建前缀，允许同目录相对资源被加载。
6. 锁文件健康检查与 `pmuxi` CLI 在子路径部署下可用；服务端把运行期前缀
   发布到 `~/.purplemux/base-path` 供本地工具读取。
7. 运行时 shim 不改写跨域地址；`withBase()` 不处理协议相对与绝对地址。
8. Electron 窗口地址与健康检查在子路径部署下指向带前缀的路径。
9. WebSocket 地址按协议归一化后判断同源：`ws:`/`wss:` 与 `http:`/`https:`
   视为同源并加前缀；真正的跨域地址仍不改写。
10. 终端字体在子路径部署下加载成功，不产生 404 与 Promise reject。
11. `public/sw.js` 不依赖 `URL` 全局：通知图标与兜底窗口的地址用注册作用域
    做字符串拼接得到；根部署下结果与改动前完全一致（`'/xxx.png'` 与 `'/'`），
    子路径下带前缀。
12. 子路径部署在**反向代理形态**下通过端到端验证：反代只放行 `/<basePath>/*`，
    带前缀的 WebSocket 与页面请求均连通，未加前缀的路径由反代拒绝。
    直连后端形态同时验证，确认未加前缀的 WebSocket 在该形态下仍可连通
    （服务端路径容错），避免把直连的偶然成功当作缺陷已修复。
13. 子路径部署与根路径部署都通过浏览器端到端验证：无前缀请求 404、
    有前缀请求正常、鉴权不被绕过、WebSocket 连通、资源与页面链接均带前缀。
14. 运行相关测试、完整 TypeScript 检查与改动文件 ESLint，并记录实际结果与限制。

见 [任务](./task.md) 和 [实施与验证](./result.md)。
