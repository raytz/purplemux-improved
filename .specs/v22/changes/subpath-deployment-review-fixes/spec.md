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

## 第五轮：代码评审发现（浏览器之外的客户端与安全回归）

前四轮的验证聚焦在「浏览器内」与「服务端」两侧，遗漏了另一类边界：
**在浏览器之外运行、拿不到运行时 shim 的客户端**。第五轮按评审意见逐条核实，
确认下列问题成立并修复。

### 问题 12（P0）：生产 `/_next/*` WebSocket 升级绕过认证（安全回归）

`server.ts` 的 `startProd` 里新增了 `/_next/*` 的 upgrade 分支，
但它被放在 `verifyWebSocketAuth` **之前**。对照 `origin/main`：
改动前这些 upgrade 会落到认证检查并被 401 拒绝。

服务绑定 `0.0.0.0` 时，任意 LAN 客户端发 `Upgrade: websocket /_next/anything`
即可无会话/令牌直通内部 Next 服务器。

修复：删除生产分支里认证之前的 `/_next/*` 短路，
使 `startProd` 的认证门槛与 `origin/main` 完全一致。

### 问题 13（P1）：hook 脚本与 Codex launcher 仍请求根路径

以下客户端在浏览器/shim 之外运行，运行时前缀 shim 覆盖不到：

- `status-hook.sh`、`codex-hook.sh`、`question-hook.sh`（`hook-settings.ts` 生成）；
- `statusline.sh`（`statusline-script.ts` 生成）；
- Codex launcher（`providers/codex/index.ts` 的 `fetchArgsOnce`）。

PR 为 `pmuxi` CLI 做了同样的适配，却漏了这些。
子路径部署下这些请求 404 且被 `|| true` / `exit 0` 吞掉，
表现为会话状态永不更新、Codex 启动失败、用户提问无法浮出、statusline 为空。

修复：统一从服务端发布的 `~/.purplemux/base-path` 读前缀并拼到请求 URL 上。

### 问题 14（P1）：service worker 的 `importScripts` 用根绝对路径

`public/sw.js` 的图标与 openWindow 都做了作用域转换，唯独
`importScripts('/notification-history.js')` 没改。
子路径部署下 SW 位于 `/<basePath>/sw.js`，该加载 404（直连与反代都如此），
try/catch 只告警，导致 IndexedDB 通知历史零记录且无错误浮现。

修复：改用相对路径 `'notification-history.js'`。

### 问题 15（P1）：跨前缀草稿被丢弃，旧前缀缩略图不可访问

- 草稿缩略图存的是「保存当时」的部署前缀。换 basePath 后，
  `isUploadImageUrl` 只剥离当前前缀，旧前缀草稿被整条过滤掉，未发送附件静默消失；
- 根路径草稿虽然通过过滤，但原样返回的地址在子路径下仍然 404。

修复：恢复草稿时从缩略图自身的 `/api/uploads/...` 段重建当前部署下的地址。

### 问题 16（P1）：健康探测的前缀候选不对称

- `lock.ts` 的 `checkHealth` 只用「无前缀 + 本进程前缀」两个候选。
  已有实例跑在另一个前缀时两者都 404，被判「不是 purplemux」而错误抢占锁；
- `electron/main.ts` 的 `getServerHealth` 只探测单一 `${basePath}/api/health`，无回退，
  根↔子路径升级重叠时桌面端会重复起服务并因撞锁而无法启动；
- `electron/server-launcher.ts` 同样只认构建产物里的前缀。

修复：三处统一为「无前缀 + 本进程前缀 + `base-path` 文件里的运行期前缀」，
且 `base-path` 文件此刻仍保存着运行实例的前缀。

### 问题 17（P1）：健康探测的超时回调重复推进回退链

`lock.ts` 与 `electron/server-launcher.ts` 的 `checkHealth`：
timeout 回调 `destroy()` 后调 `tryPath(index + 1)`，
被销毁的请求又触发 `'error'` 回调再次 `tryPath(index + 1)`，
第二次直接 `index >= paths.length` 提前 resolve(false)，
在途回退探测的 resolve(true) 变 no-op。

首个探测超时——恰是回退存在的目的场景——仍得到 unhealthy。

修复：加 `settled` 标志，timeout 与 error 只推进一次。

### 问题 18（P1）：Electron 的 app-update 请求与新窗口地址漏加前缀

- `electron/main.ts` 的 `assertDesktopIdle` POST `/api/app-update` 未加前缀，
  404 导致 `response.ok` 为 false，每次安装更新都误报「有任务在运行」；
- `electron/app-update-preferences.ts` 保存跳过版本同样请求根路径；
- `electron/main.ts` 的 `resolveCurrentUrl` 回退 URL 未加前缀，
  主窗口 URL 不可读时「新窗口」菜单打开 404 页。

### 问题 19（P1）：非 URL 安全的 basePath 静默失效

`stripBase` 用原始 `BASE_PATH` 与 percent-encoded 的 pathname 比较，
非 ASCII 前缀（如 `/工作台`）永不匹配——所有 WS 落入无路由的代理，
而启动日志声称成功。含 `#` 的前缀会在 URL 解析时被截断。

修复：配置解析阶段校验 basePath 是否 URL 安全，
不安全时显式告警并忽略该配置；同时 `stripBase` 对编码形态一并比较。

### 问题 20（P2）：若干次要问题

- `read-base-path.cjs` 把「JSON 格式错误」与「文件缺失」一起吞掉，
  与「无静默回退，显式告警」的原则矛盾 → 区分处理并告警；
- `tools-required.tsx` 的 `from` 校验跑在 Next 已 percent-decoded 的值上，
  含编码空格的深链被丢弃 → 允许空格并重新编码；
- 启动横幅的 `${urls[0]}/login` 未加前缀 → 补上前缀；
- fetch shim 的字符串分支只处理根相对字符串，绝对同源 URL 字符串绕过前缀
  → 字符串输入同样走同源归一化；
- `electron/main.ts` 的 `readBasePath()` 没有 dev 守卫，
  dev 会读到上次构建遗留的产物 → `!app.isPackaged` 时跳过产物读取。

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
14. 生产环境的 `/_next/*` WebSocket 升级必须经过认证检查，
    与 `origin/main` 的认证门槛一致；不因子路径适配而降低安全性。
15. hook 脚本、statusline 脚本与 Codex launcher 在子路径部署下请求带前缀的路径，
    根路径部署下请求根路径；覆盖两种前缀。
16. service worker 的 `importScripts` 使用相对路径，子路径下能加载到通知历史脚本。
17. 跨前缀草稿能恢复并指向当前部署；根路径草稿在子路径下也指向当前部署。
18. 健康探测覆盖「无前缀 / 本进程前缀 / 运行期发布前缀」三个候选；
    首个候选超时不会跳过后续候选。
19. Electron 的 app-update、空闲检查与新窗口地址都带上前缀。
20. 非 URL 安全的 basePath 被显式拒绝并告警，不静默失效。
21. 运行相关测试、完整 TypeScript 检查与改动文件 ESLint，并记录实际结果与限制。

见 [任务](./task.md) 和 [实施与验证](./result.md)。
