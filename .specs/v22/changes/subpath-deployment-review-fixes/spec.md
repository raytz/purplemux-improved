---
page: subpath-deployment-review-fixes
title: 子路径部署审查问题修复
status: DETAILED
created: 2026-11-28
depends_on:
  - ../release-v0-5-16/spec.md
  - ../mobile-file-preview-navigation/spec.md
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
  含空格的深链被丢弃 → 允许空格；回跳编码以第十轮 R2 为准；
- 启动横幅的 `${urls[0]}/login` 未加前缀 → 补上前缀；
- fetch shim 的字符串分支只处理根相对字符串，绝对同源 URL 字符串绕过前缀
  → 字符串输入同样走同源归一化；
- `electron/main.ts` 的 `readBasePath()` 没有 dev 守卫，
  dev 会读到上次构建遗留的产物 → `!app.isPackaged` 时跳过产物读取。

## 第七轮：代码评审发现（修复后的复审）

第五轮修复后再次代码评审，又发现 9 处问题。均逐条对照源码确认成立并修复，
不改变子路径部署的整体形态。

### 问题 21（P1）：健康探测的无前缀候选实际请求根路径

`src/lib/lock.ts` 的候选数组写成 `['', withBase('/api/health')]`，
后一个元素已经带上了 `/api/health`，前一个元素却是空前缀，
拼接后实际请求 `http://127.0.0.1:<port>/` 而不是 `/api/health`。
`electron/main.ts` 与 `electron/server-launcher.ts` 用的是
`prefixes.map(p => `${p}/api/health`)`，写法正确，只有 `lock.ts` 漏了映射。

后果：从根路径升级到子路径、旧实例仍在根路径运行时，无前缀候选永远探测不到，
可能把活着的实例判成「不是 purplemux」而错误抢锁。

### 问题 22（P1）：超时回调仍然重复推进回退链

`settled` 只防止 `resolve` 两次，不防止回退链推进两次。
`req.destroy()` 之后还会触发 `'error'`，此刻 `settled` 仍为 false，
`error` 回调会再次 `tryPath(index + 1)`。首个候选超时——恰是回退存在的目的场景——
会让后续候选被并发探测两遍：先失败的那条链提前 `resolve(false)`，
另一条稍后拿到健康响应时 `settle(true)` 变成 no-op。

涉及 `src/lib/lock.ts`、`electron/main.ts`、`electron/server-launcher.ts` 三处。
修复：每个请求增加独立的 `advanced` 标志，保证一次推进。

### 问题 23（P2）：新增 base-path 代码使用 `function` 关键字

`src/lib/base-path.ts` 的 `withBase`、`withoutBase`、`installBasePathShim`
以及两个运行时包装器使用 `function`，违反仓库的箭头函数约定。
包装器需要可 `new`，改用 `class extends`（同时自动继承静态常量）。

### 问题 24（P2）：`isUrlSafeBasePath` 放行 `.` / `..` 段

正则允许纯 `.` / `..` 的段，`/a/..` 这类配置能通过校验。
浏览器会把 `/a/../api/health` 规范化成 `/api/health`，
而 `stripBase` 用原始前缀比较，永不匹配，WebSocket 全部落入无路由代理。
修复：校验阶段拒绝纯 `.` / `..` 段。

### 问题 25（P2）：hook 脚本测试断言的是手抄副本

`tests/unit/lib/hook-settings-base-path.test.ts` 用内联字符串复刻了
`status-hook.sh` 的请求片段，`hook-settings.ts` 的脚本模板改动时测试仍会通过。
修复：从 `hook-settings.ts` 导出真实的 `HOOK_SCRIPT_CONTENT`，测试执行它。

### 问题 26（P2）：`sw.js` 在真实浏览器里拼出绝对地址

`self.registration.scope` 在真实浏览器里是绝对地址
（`https://host/purplemux/`），当前实现拼出的图标与兜底窗口地址也是绝对地址，
与「根部署下结果与改动前完全一致（`/xxx.png`、`/`）」的验收标准不符。
单元测试在 vm 沙箱里把 scope 设成相对值才通过，未覆盖真实形态。
修复：从 scope 中剥掉 scheme+host 得到根相对路径。

### 问题 27（P2）：EventSource 包装器丢失静态常量

WebSocket 包装器复制了 `CONNECTING/OPEN/CLOSING/CLOSED`，
EventSource 包装器没有，shim 安装后 `window.EventSource.OPEN` 为 undefined。
改用 `class extends` 后静态常量由原型链继承，两者一致。

### 问题 28（P2）：非字符串 basePath 静默回退

`read-base-path.cjs` 只处理 `typeof basePath === 'string'`，
`{"basePath": 123}` 或 `null` 既不告警也不报错，静默按根路径启动，
违背问题 20 的「区分处理并告警、无静默回退」原则。
修复：字段存在但类型不是字符串时显式告警并忽略该配置。

### 问题 29（P2）：`withBase` 的幂等判断误伤同名内部路径

`withBase` 用 `path.startsWith(base)` 推断「已带前缀」。
当 basePath 与应用顶级路由同名（如 `/api`）时，
`withBase('/api/health')` 会原样返回，漏加前缀。
修复：`withBase` 只负责给内部路径加前缀，不再推断；
来源不可控、可能已带前缀的值（`file-preview` 的 `returnTo`）
改用显式的 `withBaseOnce`。

## 第八轮：第二轮复审发现

第七轮改动后的复审又提出 10 条意见，其中 8 条成立，2 条经核实不成立。

### 问题 30（P1）：运行时 shim 对 Next 自己的资源地址二次加前缀

Next 的 `route-loader` 在客户端切换路由时用 `fetch(assetPrefix + '/_next/...css')`
加载样式，`assetPrefix` 已等于 basePath（`/purplemux/_next/...`）。
第七轮把 `withBase` 改为不再推断幂等后，shim 会再补一次前缀，
请求变成 `/purplemux/purplemux/_next/...` 而 404，首次客户端路由切换即失败。

修复：shim 内部（字符串分支与 `withBaseSameOrigin`）改用 `withBaseOnce`。
`withBase` 保持「入参一定是内部路径」的契约，供应用字面量调用。

### 问题 31（P1）：用 `class extends` 包装内建构造器

WebSocket / EventSource 是内建构造器，子类化在部分浏览器里不被支持
（构造时抛 `TypeError`），且测试用普通 class 桩掩盖了该风险。

修复：改用 `Proxy` 的 `construct` 陷阱，每次 `new` 都通过
`Reflect.construct` 创建原生实例；静态常量与 `prototype` 由 Proxy 透传，
子协议等构造函数参数原样转发。

### 问题 32（P1）：健康探测遇到非 purplemux 的 JSON 即停止

候选路径返回任意可解析 JSON（如其它应用的 `{"error":"not found"}`）时，
旧逻辑直接 `settle(false)`，不再探测后续候选，可能漏掉真正运行中的实例。

修复：只有 `app === 'purplemux'` 才判定健康，其它 JSON 与非 JSON 一样继续下一个候选，
候选耗尽才判定不可用。

### 问题 33（P1）：Electron 读取 basePath 未做 URL 安全校验

`electron/main.ts` 直接把构建产物里的 basePath 拼进窗口地址，
而服务端会忽略不合法的前缀并以根路径运行（问题 24），两侧不一致。

修复：新增 `electron/base-path.ts`，`readBakedBasePath()` 与服务端共用同一套校验规则
（URL 安全字符、拒绝 `.` / `..` 段），`main.ts` 与 `server-launcher.ts` 统一使用。

### 问题 34（P2）：`server-launcher.ts` 开发期仍读构建产物

`main.ts` 有 `!app.isPackaged` 守卫，launcher 没有。虽然 launcher 目前只由
打包应用的 launch agent 启动，仍补上 `NODE_ENV !== 'development'` 守卫保持一致。

### 问题 35（P1）：草稿缩略图重建时重复 percent-encode

`uploadImageUrlFromAnyPrefix()` 把已编码的路径段直接交给
`buildUploadImageUrl()` 再编码，`image%20name.png` 会变成
`image%2520name.png`，刷新后未发送的附件图片 404。

修复：重建前先 `decodeURIComponent` 每一段（解码失败时保留原值）。

### 问题 36（P2）：`sw.js` 的 scope 带 query/fragment

`scopePath()` 只剥 scheme+host，`https://host/purplemux/?v=2` 会得到
`/purplemux/?v=2/` 这类错误前缀。修复：先截掉 `?` / `#` 之后的内容。

### 经核实不成立的两条

- **`removePortFile()` 删除 base-path 的时序**：`removePortFile()` 先删除 `port`
  再删除 `base-path`，而 hook 脚本都以 `port` 文件存在为前置条件；
  服务端 shutdown 也先调用 `removePortFile()` 再 `server.close()`，
  此时新的 hook 已因 `port` 缺失而退出，不存在「有 port 无前缀」的窗口。
- **`httpOrigin()` 把 `ws:` 与 `http:` 视为同源**：页面 origin 只会是
  `http:` / `https:`，与 `ws:` / `wss:` 归一化后比较，
  实际上等价于 `http↔ws`、`https↔wss` 的成对匹配；
  `http` 页面 + `wss`、`https` 页面 + `ws` 都会被判为跨域而不改写。

## 第九轮：第三轮复审发现

第三轮复审提出 5 条意见，4 条成立并修复，1 条核实不成立。

### 问题 37（P2）：新增的 `electron/base-path.ts` 未纳入版本控制

该文件是第八轮新增的模块，若提交时遗漏，检出的 Electron 入口会因找不到模块而无法编译。
处理：已用 `git add -N` 标记，使其进入差异与后续提交。

### 问题 38（P2）：WebSocket 相对地址被解析成 http(s) 协议

`resolveTarget()` 以页面地址为基准解析相对 URL，得到 `https://host/...` 后
直接传给原生 WebSocket 构造器，而它只接受 `ws:` / `wss:`。
原生行为下相对地址本身也会失败，但 shim 应给出正确的目标地址。

修复：新增 `resolveWebSocketTarget()`，解析后把 `http:` / `https:` 换成 `ws:` / `wss:`。

### 问题 39（P2）：`post-build.js` 只匹配无引号的 CSS 字体地址

只匹配 `url(/fonts/`；若构建输出保留引号（`url("/fonts/...`），补前缀会静默失效。
修复：正则同时匹配无引号、单引号与双引号写法并保留原引号。

### 问题 40（P2）：`read-base-path.cjs` 使用 `function` 关键字

该文件是本分支新增的模块，5 个函数声明违反仓库的箭头函数约定。
修复：全部改为箭头函数常量，保持定义顺序。

### 经核实不成立的一条

- **`new Request(url, request)` 破坏流式 body**：以 `Request` 作为第二参数的写法
  是 Service Worker 改写请求 URL 的标准做法（`new Request(newUrl, event.request)`），
  浏览器与 undici 均接受；在本仓库 Node 环境下实测（含 ReadableStream body 与 `duplex`）
  也正常。仓库内也没有任何调用点把 `Request` 对象传给 `fetch`。

## 第十轮：附件草稿与预检回跳回归

- **R1（补充问题 4、15、35）**：过滤条件中的 `||` 绕过了前面的字段检查。
  一条坏记录即可触发外层异常处理，导致同一标签的所有草稿都无法恢复；仅有旧前缀缩略图的记录也可能被误收。
  先逐条确认对象及四个字符串字段，再在括号内判断当前或历史上传地址。上传地址工具遇到非字符串应返回无匹配。
  重建只处理 pathname 中的上传路径，保留原始 query 和 fragment，包括其中已有的百分号转义。
- **R2（替代问题 20 的回跳编码约定）**：`requireAuth` 把 `resolvedUrl` 编成一个 `from` 参数。
  路由解析外层参数后，深链内部的 `%2F`、`%20` 仍然有效，整串 `encodeURI` 会把 `%` 再编码为 `%25`。
  预检通过后将校验过的 `from` 直接交给 `withBase`，保留 query 和 fragment，字面空格交由浏览器序列化。
  预检页和预览页共用站内路径字符校验，拒绝非字符串、非单斜杠开头、控制字符及反斜杠。
  预检页可以返回受保护的站内页面；预览页沿用 PN-02，只接受应用首页及其 query、fragment。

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
22. 健康探测的三个候选都请求 `${prefix}/api/health`：无前缀候选请求 `/api/health`，
    不请求站点根路径。
23. 任一候选超时后回退链只推进一次，后续候选不会被并发重复探测。
24. `src/lib/base-path.ts` 的函数使用箭头函数或 `class`，不使用 `function` 关键字。
25. `.` / `..` 段的 basePath 被校验拒绝；配置字段类型错误时显式告警。
26. hook 脚本测试执行 `hook-settings.ts` 真实生成的脚本内容。
27. `sw.js` 的通知图标与兜底窗口在真实（绝对）scope 下仍是根相对地址：
    根部署为 `/xxx.png`、`/`，子路径部署为 `/purplemux/xxx.png`、`/purplemux/`。
28. WebSocket 与 EventSource 包装器都继承静态常量。
29. basePath 与应用路由同名（如 `/api`）时，`withBase('/api/health')`
    仍得到 `/api/api/health`；可能已带前缀的外部值仍只加一次前缀。
30. 运行时 shim 对已带前缀的 Next 资源地址（`/<basePath>/_next/...`）不再重复加前缀；
    WebSocket / EventSource 的构造函数参数（子协议、init）原样转发。
31. 健康探测遇到非 purplemux 的 JSON 响应时继续尝试后续候选，候选耗尽才判定不可用。
32. Electron 与服务端使用同一套 basePath 校验，不合法时都按根路径处理；
    launcher 在开发期不读取构建产物。
33. 草稿缩略图重建不重复 percent-encode，含空格与非 ASCII 的文件名刷新后仍可加载。
34. `sw.js` 的注册作用域带 query / fragment 时，图标与兜底窗口地址仍正确。
35. WebSocket 相对地址解析后按页面协议映射为 `ws:` / `wss:`，再传给原生构造器。
36. `post-build.js` 的字体地址补前缀同时兼容 `url(/fonts/)`、`url("/fonts/")`、`url('/fonts/')`。
37. 在合法草稿之间插入 `null`、非对象、缺字段或字段类型错误的记录，只恢复合法项，保持顺序和元数据。
    旧前缀缩略图换到当前前缀，`image%20name.png?v=2#part` 的文件名、查询和片段均正确；地址工具安全拒绝非字符串。
38. 在 `/purplemux` 部署下，预检通过后返回 `/purplemux/file-preview?file=%2Fuploads%2Fmy%20file.png`；
    带字面空格、query、fragment 的合法回跳保留其含义。站外或非法目标回退应用首页；
    文件预览允许首页 query、fragment 中的空格，并继续拒绝其他页面。

见 [任务](./task.md) 和 [实施与验证](./result.md)。
