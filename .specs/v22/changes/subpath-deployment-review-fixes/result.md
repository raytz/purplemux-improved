# 实施与验证

## 实施

### 问题 1（P1）：运行期 basePath 来自实际运行的构建产物

- `scripts/read-base-path.cjs`：新增 `readBakedBasePath()` 与 `resolveBasePath()`。
  `readBakedBasePath()` 依次尝试 `<dir>/.next/standalone/.next/required-server-files.json`
  与 `<dir>/.next/required-server-files.json`，读不到返回 `undefined`（表示「没有构建产物信息」，
  不再与「根路径」混淆）。`resolveBasePath()` 以构建产物优先、配置文件兜底，
  并支持 `useBuildArtifact` 与 `artifactDir` 两个选项。
- `server.ts`：basePath 改为从 `resolveBasePath()` 取得，应用目录不再用 `process.cwd()`，
  而是取 `__PMUX_APP_DIR`（配置文件所在目录）与 `__PMUX_APP_DIR_UNPACKED`
  （Electron 下 standalone 产物所在目录）。生产读构建产物，开发期不读产物
  （`useBuildArtifact: !dev`），避免引用上一次构建的过期值。找不到产物时明确告警，
  不再静默回退。

### 问题 2（P1）：自定义服务端与 Next 侧共享同一前缀

- `server.ts`：把解析出的 basePath 写回 `process.env.NEXT_PUBLIC_BASE_PATH`，
  独立 tsup 打包的服务端模块据此与 Next 侧保持一致。
- `src/lib/base-path.ts`：原先导出模块加载时求值的常量 `BASE_PATH`，
  改为 `getBasePath()` 在调用时读取环境变量并归一化（去空白、补前导 `/`、去尾部 `/`）。
  `withBase()` 行为不变，另加 `withoutBase()` 用于把带前缀地址还原成应用内部路径。

### 问题 3（P2）：带前缀的图片参与消息标记剥离

- 新增 `src/lib/upload-image-url.ts`：`buildUploadImageUrl()` 生成带前缀的上传图片地址，
  `isUploadImageUrl()` 先剥前缀再判断是否指向上传接口。
- `src/lib/input-message-match.ts`、`src/lib/uploads-store.ts` 改用上述共享函数，
  `imageCount` 统计不再漏掉带前缀的地址。

### 问题 4（P2）：附件草稿恢复兼容带前缀缩略图

- `src/lib/attachment-draft.ts`：缩略图过滤改用 `isUploadImageUrl()`，
  同时兼容当前 basePath 与此前保存的根路径草稿。

### 问题 5（P2）：预览 CSP 使用相同构建前缀

- `src/lib/session-files.ts`：`getSessionFileCsp()` 用 `withBase('/api/session-files/')`
  生成允许的来源，与预览地址使用同一前缀。

### 顺带修正

- `scripts/post-build.js`：CSS 字体路径补前缀时遍历 `<root>/.next/static`，
  与后续复制到 standalone 的源目录保持一致（原用 `process.cwd()`，从其他目录执行时改不到）。
- `src/pages/reset.tsx`、`src/pages/tools-required.tsx`：补上遗漏的根路径跳转前缀。
  `tools-required` 的 `from` 来自服务端 `resolvedUrl`（Next 在路由前已剥离 basePath），
  因此仍需 `withBase()` 补前缀；同时限制 `from` 只接受站内绝对路径，避免被用作站外跳转。
- `public/sw.js`：通知点击后的兜底开窗由 `openWindow('/')` 改为按注册作用域解析，
  与同文件里通知图标的处理保持一致。
- `src/pages/api/manifest.ts`：改用共享的 `withBase()`，不再自行拼接前缀。

## 自行代码审核发现并修复的问题

以下是本次改动后在 PR #100 基础上继续审查发现的问题，均已修复并补充回归测试。

### `withBase()` 误处理协议相对地址

原实现只判断 `path.startsWith('/')`，协议相对地址 `//cdn.example.com/x`
会被加上 basePath 前缀变成 `/purplemux//cdn.example.com/x`。
现在额外排除 `startsWith('//')`，绝对地址（`https://…`）本来就不以 `/` 开头，
不受影响。

### 运行时 shim 改写跨域地址

`installBasePathShim()` 对 `URL` / `Request` 对象无条件改写 pathname，
跨域请求的 pathname 被加上前缀后会打到不存在的地址。
现在 URL 分支统一走 `withBaseSameOrigin()`，只对同源地址加前缀；
`Request` 分支同样先比较 origin。

实现过程中还修正了一个自查发现的缺陷：`Request` 分支最初写成
`patched.href !== u.href`，而 `patched` 与 `u` 是同一个对象，条件恒为 false，
同源 `Request` 永远不会被加上前缀。现改为先保存 `original` 再比较。

### 锁文件健康检查与 `pmuxi` CLI 未适配子路径

- `src/lib/lock.ts`：`checkHealth()` 原来只请求 `/api/health`，子路径部署下 404，
  已运行实例会被误判而错误抢占锁。现在依次尝试无前缀与带前缀路径。
- `src/lib/hook-settings.ts`：启动时把运行期 basePath 写入 `~/.purplemux/base-path`，
  退出时一并清理（与 `port` 文件同生命周期）。
- `bin/cli.js`：`pmuxi` 原来直接拼接 `/api/...`，子路径部署下全部 404。
  现在从 `~/.purplemux/base-path` 读取前缀并统一经 `apiPath()` 拼接，
  覆盖 `api()`、`apiRaw()`、`api-guide` 与 `upload()` 四处调用点。

### Electron 桌面端未适配子路径

`electron/main.ts` 的 3 处 `loadURL('http://localhost:port')` 与健康检查请求
`/api/health` 都假设站点在根路径，子路径部署下窗口会 404。
现在从打包进 asar.unpacked 的 standalone 产物读取 basePath 并拼到地址上。
`electron/server-launcher.ts` 的健康检查同样改为依次尝试无前缀与带前缀路径。

## 子路径部署的实测验证

用真实的 `/purplemux` 构建产物（`.next/standalone/`）与本次构建的 `dist/server.js`，
在**与安装目录不同的 cwd**（`/tmp/pmux-elsewhere`）启动生产服务器，
`__PMUX_APP_DIR` 指向模拟安装目录，配置文件刻意缺失：

| 验证项 | 结果 |
| --- | --- |
| 启动告警 | 输出「构建产物为 /purplemux，配置文件为 (根路径)」，取构建值 |
| `GET /purplemux/api/health` | 200 |
| `GET /api/health`（无前缀） | 404 |
| `GET /purplemux/api/cli/workspaces`（带 token） | 200 |
| `GET /api/cli/workspaces`（无前缀） | 404 |
| `GET /purplemux/api/manifest` | `id`/`start_url`/`scope` 均为 `/purplemux/` |
| `GET /purplemux/`（未登录） | 307 → `http://…/purplemux/login` |
| `GET /purplemux/stats`、`/reports`、`/reset`、`/webview`（未登录） | 均 307 → 带前缀的 `/purplemux/login` |
| `GET /purplemux/api/uploads/*`、`/api/session-files/*`、`/api/config`（未登录） | 均 401（鉴权未被绕过） |
| WebSocket 升级 `/purplemux/api/install`（免鉴权路径） | 101 Switching Protocols |
| WebSocket 升级 `/api/install`（无前缀） | 连接失败 |
| `~/.purplemux/base-path` 内容 | `/purplemux` |
| `pmuxi workspace list` | 正常返回工作区 JSON |
| 锁健康检查（子路径实例） | 识别为「已运行」 |

其中 WebSocket 一项是 P1 修复的决定性证据：`/purplemux/api/install` 能升级成功，
而无前缀的 `/api/install` 失败，说明 `stripBase` 确实把带前缀路径路由到了处理器。

### 测试

- `tests/unit/lib/base-path.test.ts`：前缀加与去、重复前缀、相对路径、归一化。
- `tests/unit/lib/upload-image-url.test.ts`：带/不带前缀的地址生成与识别。
- `tests/unit/lib/input-message-match.test.ts`：带前缀图片的 `[Image #N]` 剥离、纯图片回执、
  根路径行为不变。
- `tests/unit/lib/attachment-draft.test.ts`：带前缀草稿恢复、旧根路径草稿恢复、
  非上传图片仍被拒绝。
- `tests/unit/lib/session-files.test.ts`：根路径与带前缀两种 CSP。
- `tests/cli/read-base-path.test.cjs`：standalone 产物读取、产物优先、产物缺失、
  开发期忽略产物。

## 本次验证

| 验证 | 结果 |
| --- | --- |
| 相关 vitest 文件（base-path、base-path-shim、upload-image-url、input-message-match、attachment-draft、session-files、codex-input-receipt、timeline-display-hook、uploads-store、api/session-files、server-agent-startup、hook-settings） | 11 个文件 109 项通过 |
| `node --test tests/cli/*.test.cjs` | 171 项通过（新增 7 项 read-base-path + 4 项 base-path 前缀用例） |
| `node_modules/.bin/tsc --noEmit` | 通过（无输出） |
| 改动文件 `node_modules/.bin/eslint` | 0 error（`scripts/*.js` 命中 ESLint 忽略规则，仅提示 warning） |
| 完整 `vitest run` | 242 个文件通过、6 个文件失败（21 项） |
| 单独运行这 6 个文件 | 4 个通过，2 个失败（`terminal-keys-ui`、`terminal-write-queue`） |
| 单独运行这 2 个文件（PR #100 原始提交的独立 worktree） | 同样失败，原因均为 5000 ms 测试超时 |

### 失败项说明

完整套件中剩余的失败文件是 jsdom 交互与 xterm 压测用例，在本机并行全量运行时
触发 5 秒超时。已在 PR #100 原始提交的独立 worktree（`/tmp/pmux-pristine`）上
单独运行 `terminal-keys-ui` 与 `terminal-write-queue`，结果同样失败（超时），
确认与本次改动无关，属于本机环境性能导致的既有不稳定项。
全量运行时的失败文件集合会随机器负载浮动（本次 6 个，之前的运行是 3 个），
这也是判定其为环境问题的依据。

### 受控复现

- 「从其他 cwd 启动的安装包」：构造只含 `.next/standalone/.next/required-server-files.json`
  的安装目录（`basePath=/purplemux`），`resolveBasePath()` 返回 `/purplemux`。
- 「构建时 `/purplemux`、启动配置为根路径」：移除配置文件后仍返回 `/purplemux`（取构建产物），
  `configured` 为空字符串。
- 端到端链路：服务端解析出 `/purplemux` 并写入 `process.env.NEXT_PUBLIC_BASE_PATH` 后，
  `uploadPathToImageUrl()` 生成 `/purplemux/api/uploads/ws/tab/image.png`，
  `isUploadImageUrl()` 对该地址返回 true。
- 构建产物核对：既有 `/purplemux` 构建的 Next bundle 中
  `process.env.NEXT_PUBLIC_BASE_PATH` 确实被内联为字面量 `"/purplemux"`；
  `.next/standalone/.next/required-server-files.json` 的 `config.basePath` 同为 `/purplemux`。

## 未完成与限制

- 未在浏览器中验证预览 CSP 的实际拦截行为与草稿恢复的端到端表现
  （这两项缺少可自动化的稳定断言，仅做代码层修复与单元测试）。
- 开发期不读构建产物的取舍：开发时若 `purplemux.config.json` 与上次构建的
  `basePath` 不一致，需要改配置文件或重新构建，前端与自定义服务端会同步变化。

---

# 浏览器端到端验证（第二轮）

上一轮的「未完成与限制」里提到没有真实构建、没有浏览器实测。
本轮补齐了这两项，并在实测中发现并修复了两个新问题。

## 真实构建与部署

- 执行完整 `pnpm build`（`next build` + `scripts/post-build.js` + `tsup`），
  `purplemux.config.json` 写 `{"basePath": "/purplemux"}`。
  构建产物 `required-server-files.json` 的 `config.basePath` 为 `/purplemux`，
  Next bundle 里 `NEXT_PUBLIC_BASE_PATH` 已内联为字面量 `"/purplemux"`。
- 按 npm 包布局部署：`server.js`（tsup 产物）+ `.next/standalone/`（Next 应用），
  从**另一个 cwd**（`/tmp/pmux-run`）启动，用 `__PMUX_APP_DIR` 指向安装目录，
  `HOME` 指向隔离目录，避免干扰用户正在运行的 0.5.16 实例。
- 另做一份**根路径部署**产物（移除配置文件重新构建）做对照，确认默认部署无回归。

构建期注意：worktree 里的 `node_modules` 是指向主仓库的符号链接，
Turbopack 报 `Symlink [project]/node_modules is invalid, it points out of the
filesystem root` 而构建失败。改为 `cp -al` 硬链接复制后构建正常。

## 新发现并修复的问题

### 问题 9（P1）：WebSocket 地址没有加前缀

浏览器实测显示状态 WebSocket 连的是 `ws://127.0.0.1:8790/api/status`（无前缀），
握手返回 401，页面功能不可用。

根因：shim 用 `url.origin !== location.origin` 判断同源，
但 WebSocket URL 的 origin 协议是 `ws:`，页面是 `http:`，永远不相等，
于是被当作跨域地址跳过加前缀。`fetch` 不受影响（协议相同），
所以只有 WebSocket 这条链路断掉——单元测试此前只覆盖了 `fetch`，没有覆盖 WS。

修复：新增 `httpOrigin()` 把 `ws:`/`wss:` 归一化为 `http:`/`https:` 后再比较；
`wss:` 仍归一化为 `https:`，保持与页面协议的对应关系。
回归测试新增两条：同源 WS 加前缀、跨域 WS 不改写。

### 关于问题 9 的因果描述更正（第三轮实测）

第一轮把失败归因为「握手 401」。第三轮用真实反向代理复测后，
这个描述不准确，需要更正——**失败与否取决于部署形态**：

| 部署形态 | `/api/status`（无前缀） | `/purplemux/api/status`（带前缀） |
| --- | --- | --- |
| 直连后端 | **101 成功** | 101 成功 |
| 反代只放行 `/purplemux/*` | **404 失败** | 101 成功 |

直连形态下未加前缀的 WS 之所以能连通，是因为服务端 `stripBase()`
对不带前缀的路径原样返回，`WS_PATHS` 仍能命中，且会话 Cookie 是 `Path=/`，
两个路径都在 Cookie 作用域内。

所以第一轮 Playwright 验证（全绿）测的是**直连形态**，
恰好掩盖了这个缺陷；而该形态下恰恰「本来就能连」，
把「未加前缀也能连」误读成「加前缀后也能连」，掩盖了真实反代形态下的 404。
第一轮的因果描述（401）只在反代形态下成立。

结论不变：WebSocket 地址必须带前缀，修复本身正确且必要。
但验证口径需要修正，见下方「第三轮验证」。

### 问题 10（P2）：终端字体 404

浏览器实测出现 `404 GET /purplemux/fonts/MesloLGLDZNerdFont-Regular.woff2`，
以及随之而来的 `PAGEERROR: A network error occurred.`。

根因：`src/hooks/use-terminal.ts` 用 `new FontFace(... "url('/fonts/...')")`
动态加载字体。这条路径不经过 `scripts/post-build.js` 的 CSS 补丁
（补丁只处理 `.css` 文件里的 `url(/fonts/`），也不经过 `withBase()`，
于是请求未加前缀的路径得到 404，`FontFace.load()` 的 Promise reject。

修复：改用 `withBase('/fonts/...')` 构造字体地址。
（`_document.tsx` 的 preload 此前已用 `withBase()`，CSS 由 post-build 补前缀，均无需改动。）

## Playwright 验证结果

子路径部署（`http://127.0.0.1:8790/purplemux`），**17/17 通过**：

| 检查 | 结果 |
| --- | --- |
| 未加前缀 `/` → 404 | 通过 |
| 未加前缀 `/api/health` → 404 | 通过 |
| 加前缀 `/` → 重定向 `/purplemux/login` | 通过 |
| 登录后离开 `/login` | 通过 |
| 状态 WS 带前缀（`/purplemux/api/status`） | 通过 |
| 登录后无 WebSocket 错误 | 通过 |
| 登录后无 4xx/5xx 响应 | 通过 |
| 同源资源（link/script/img）全部带前缀 | 通过 |
| 跨域资源（Google Fonts）未被改写 | 通过 |
| 三个字体资源均 200 | 通过 |
| `FontFace` 实际加载成功 | 通过 |
| 站内 `a[href^="/"]` 全部带前缀 | 通过 |
| 页面 `/`、`/stats`、`/reports`、`/reset`、`/webview`、`/file-preview` 均 200 且渲染 | 通过 |
| 登录后 `/api/config` → 200 | 通过 |
| 未登录 `/api/config`、`/api/session-files/*`、`/api/uploads/*`、`/api/workspace` → 401 | 通过 |
| 未加前缀 `/api/config` → 404（鉴权不可绕过） | 通过 |
| 带 cookie 的状态 WS 实际连通 | 通过 |
| `fetch('/api/config')` 经 shim 自动补前缀 | 通过 |
| `/sw.js` 带前缀可访问（200） | 通过 |

根路径部署对照（`http://127.0.0.1:8791`），**11/11 通过**：
登录与页面渲染正常、WS 地址不带前缀、无 4xx/5xx、字体 200、四个页面均 200。

说明：根路径部署下访问 `/purplemux/` 会落到 `/login`，
这是鉴权中间件对任何未知路径的统一行为（`/nonexistent-xyz/` 同样如此），
不是子路径残留。

## 本轮验证命令与结果

| 验证 | 结果 |
| --- | --- |
| `pnpm build`（子路径，完整构建） | 通过 |
| `pnpm build`（根路径，完整构建） | 通过 |
| `npx tsc --noEmit` | 通过（无输出） |
| 改动文件 `npx eslint` | 0 error |
| 相关 vitest（base-path-shim、base-path、upload-image-url、session-files、input-message-match） | 5 个文件 47 项通过 |
| `node --test tests/cli/*.test.cjs` | 171 项通过 |
| 完整 `vitest run` | 246 个文件通过、2 个文件失败（6 项） |
| 失败文件单独运行（带本次改动） | `terminal-keys-ui` 通过、`terminal-write-queue` 失败（5000 ms 超时） |
| 失败文件单独运行（`git stash` 掉本次改动，基线 `b1222140`） | 同样 2 个文件失败（超时） |

失败项说明：与上一轮结论一致，`terminal-keys-ui` 与 `terminal-write-queue`
是 jsdom 交互与 xterm 压测用例，在本机触发 5 秒超时。
把本次改动 stash 掉、在基线提交上单独运行这两个文件，结果同样失败，
确认与本次改动无关。这两个文件也不 import 本次改动的模块。

---

# 第三轮验证：反向代理形态（补齐第一轮的验证盲区）

第二轮的 Playwright 验证全部直连后端，掩盖了「WebSocket 是否真的必须带前缀」
这个问题。本轮补上反向代理形态。

## 验证装置

用一个最小 Node 反代模拟 basePath 部署的典型形态：

- 只放行 `/purplemux/*`，其余路径直接 404；
- HTTP 请求转发到后端（8792），`Upgrade` 请求做 TCP 层透传。

后端是完整的子路径部署实例（`basePath=/purplemux` 的真实构建产物），
登录后拿到 `session-token` Cookie。

## 结果

服务端侧（带 Cookie 的裸 WebSocket 客户端）：

| 请求路径 | 直连后端 8792 | 经反代 8793 |
| --- | --- | --- |
| `/api/status` | 101 成功 | **404 失败** |
| `/purplemux/api/status` | 101 成功 | 101 成功 |
| `/api/sync` | 101 成功 | **404 失败** |
| `/purplemux/api/sync` | 101 成功 | 101 成功 |

浏览器侧（Playwright，经反代访问 `http://127.0.0.1:8793/purplemux`），**4/4 通过**：

| 检查 | 结果 |
| --- | --- |
| 经反代登录成功 | 通过（`url=http://127.0.0.1:8793/purplemux/`） |
| WebSocket 地址带前缀 | 通过 |
| 无 WebSocket 连接错误 | 通过 |
| 无 4xx/5xx 响应 | 通过 |

## 结论

- WebSocket **必须**带 basePath 前缀：真实反代形态下未加前缀的路径被反代拒绝。
- 直连形态下未加前缀也能连通，是服务端路径容错带来的偶然结果，
 不能用来判断「加不加前缀都行」。
- 第二轮那句「状态 WS 握手返回 401」只在反代形态下成立；
 直连形态下是 404（反代拒绝）或 101（服务端容错），不是 401。
- 修复（`httpOrigin()` 归一化）本身正确且必要：没有它，
  经反代部署时所有 WebSocket 不可用。

---

# 第四轮：CI 暴露的 service worker 回归

## 发现方式

推送后 GitHub Actions 的 `check` 作业失败：
`tests/unit/lib/notification-worker.test.ts` 报 `ReferenceError: URL is not defined`。

## 定位

先用独立 worktree 检出 `origin/main`（`14679fb5`）跑同一用例，结果**通过**——
说明不是上游既有问题，而是本分支引入的回归。

再单独检出 PR #100 的提交（`6bad55d6`）跑同一用例，同样失败，
说明这个失败**在 PR #100 上就已存在**，本分支只是把它保留了下来。

失败点在 `push` 事件处理函数：PR #100 把图标改成
`new URL('android-chrome-192x192.png', self.registration.scope).href`，
而该用例把 `public/sw.js` 放进 `node:vm` 沙箱执行，
只注入了 `Response`，沙箱里 `typeof URL === 'undefined'`。

`URL` 是宿主（浏览器 / Node）提供的全局对象，不是 ECMAScript 内建，
所以这不是测试环境造错，而是真实约束：
service worker 代码不应依赖在某些宿主上下文里可能不存在的全局对象。

> PR #100 的 CI 之所以是绿的：上游 `main` 当时的用例只走到
> `notificationclick` 分支，`push` 处理函数里的 `new URL` 没被执行到；
> `main` 上新增了这个用例后才暴露出来。

## 修复

`public/sw.js` 改用注册作用域做字符串拼接，不再依赖 `URL`：

```js
const scopePath = (relativePath) => {
  const scope = (self.registration && self.registration.scope) || '/';
  const base = scope.endsWith('/') ? scope : `${scope}/`;
  return `${base}${relativePath}`;
};
```

根部署下 `scope` 为 `/`，结果与改动前完全一致（`'/xxx.png'`、`'/'`）；
子路径下 `scope` 为 `/purplemux/`，结果自动带前缀。

## 验证

- `tests/unit/lib/notification-worker.test.ts`：原有用例恢复通过；
  新增用例覆盖子路径作用域（图标、badge、兜底窗口都指向 `/purplemux/`）。
- 真实浏览器（子路径部署，Playwright）**10/10 通过**：
  - SW 已注册，scope 为 `http://127.0.0.1:8794/purplemux/`；
  - icon / badge / openWindow 地址均带前缀；
  - icon、badge 资源实际可访问（200）；
  - 未加前缀的 icon 用裸请求（绕过运行时 shim 的 `XMLHttpRequest`）确认 404；
  - `sw.js` 代码中不含 `new URL`（注释除外）。
- 完整 `pnpm test`：**260 个文件、2614 项全部通过**（修复前 1 个文件失败）。

---

# 第五轮：代码评审意见的核实与修复

## 为什么前几轮没发现

前四轮的验证聚焦在「浏览器内」与「服务端」两侧，遗漏了第三类边界：
**在浏览器之外运行、拿不到运行时 shim 的客户端**。具体是：

- hook / statusline 脚本（在 shell 进程里 curl）；
- Codex launcher、Electron 主进程（Node 侧 fetch）；
- service worker 自身的 `importScripts`；
- 「多个前缀共存」时的健康探测对称性；
- 以及我自己在 `startProd` 里引入的一处认证门槛回归。

这轮评审把这几条都挖出来了，逐条核实后确认成立。

## 逐条核实结论

| 编号 | 评审发现 | 核实 |
| --- | --- | --- |
| 1 | 生产 `/_next/*` WS 升级绕过认证 | **成立**：`startProd` 的 `/_next/` 分支插在 `verifyWebSocketAuth` 之前；`origin/main` 无此短路 |
| 2 | hook 脚本烘焙根绝对 URL | **成立**：四处 curl 全是根路径 |
| 3 | `sw.js` 的 `importScripts` 根绝对 | **成立**：同文件其它三处都做了作用域转换，唯独它没改 |
| 4 | 跨前缀草稿被拒绝 / 旧前缀缩略图不可访问 | **成立**：旧前缀整条被过滤；根路径草稿通过过滤但地址仍指向根路径 |
| 5 | `lock.ts` 只用本进程 basePath 探测 | **成立**：候选只有「无前缀 + 本进程前缀」 |
| 6 | `electron/main.ts` 健康检查无回退 | **成立**：只探测 `${basePath}/api/health` |
| 7 | 健康探测超时双重推进 | **成立**：实测事件顺序为 timeout → destroy → error，回退候选被跳过 |
| 8 | Electron `assertDesktopIdle` 未加前缀 | **成立**：`:611` 与 `app-update-preferences.ts:15` 都是根路径 |
| 9 | `file-preview.tsx` 返回链接未包 `withBase` | **成立**：anchor 绕过 shim |
| 10 | `stripBase` 与 percent-encoded pathname 比较 | **成立**：非 ASCII 前缀永不匹配（已实测） |

次要 5 项同样成立，均已修复。

## 修复与验证

### 安全回归（问题 12）

删除 `startProd` 中认证之前的 `/_next/*` 短路后，
与 `origin/main` 的 `startProd` upgrade 处理逐行对比完全一致。

### 健康探测（问题 16、17）

用一段独立脚本复现了原缺陷：

```
timeout -> destroy + tryPath(1)
error    -> tryPath(1)          <- 重复推进
timeout -> destroy + tryPath(2)
resolve(false) at index 2        <- 回退链被跳过
```

加 `settled` 标志后，同一场景下三个候选都会被访问，
第三个候选（运行期发布前缀）不再被跳过。

### 跨前缀草稿（问题 15）

`/api/uploads/` 段重建当前部署地址，根路径与旧前缀草稿都能恢复：

- 根路径草稿 → `/purplemux/api/uploads/ws/tab/image.png`
- 旧前缀草稿 → `/purplemux/api/uploads/ws/tab/image.png`

同时保留原有语义：`/purplemuxology/api/uploads/...` 这类相似前缀不被当成上传地址。

### 非 URL 安全的 basePath（问题 19）

配置解析阶段新增 `isUrlSafeBasePath()`：
非 ASCII、`#`、`?`、空格、反斜杠一律拒绝并显式告警；
`stripBase` 同时比较原始与 percent-encoded 形态作为兜底。

### hook 脚本（问题 13）

新增功能测试：真实生成脚本、真实起本地 HTTP 服务、真实执行 shell，
断言请求路径分别是 `/purplemux/api/status/hook` 与 `/api/status/hook`。

### 本轮验证

| 验证 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过（无输出） |
| 改动文件 `npx eslint` | 0 error |
| 完整 `vitest run` | 261 个文件，2591 项通过；2 个文件（12 项）因 5 秒超时失败 |
| 失败文件单独运行 | `terminal-keys-ui`、`terminal-write-queue` **全部通过** |
| `node --test tests/cli/*.test.cjs` | 174 项通过（新增 3 项 basePath 校验用例） |
| 新增用例 | hook 脚本功能测试 2 项、Codex launcher 子路径 1 项、basePath URL 安全 3 项 |

失败的两个文件是 jsdom 交互与 xterm 压测用例，在本机并行全量运行时触发
5 秒超时；单独运行全部通过，且不 import 本轮改动的任何模块，
与本轮改动无关（此前已在基线提交上复现过同样的失败）。

## 未完成与限制

- Electron 侧（`main.ts`、`server-launcher.ts`、`app-update-preferences.ts`）
  本轮只做了源码修复与类型检查，未做桌面端实机验证。
- 多前缀共存场景（问题 16）已用独立脚本验证候选路径的访问顺序，
  但未在真实「两个实例同时运行」的环境下端到端复现。

## 第六轮：修复后的浏览器端到端验证

用修复后的代码重新执行 `pnpm build`（`purplemux.config.json` = `{"basePath":"/purplemux"}`），
按 npm 包布局部署到 `.pmux-run/app`，从另一个 cwd 启动生产服务器（端口 8791，
`HOME` 隔离到 `.pmux-run/app/home`），再用 Playwright 做真实浏览器验证。

构建产物 `required-server-files.json` 的 `config.basePath` 为 `/purplemux`，
standalone 内联的 `NEXT_PUBLIC_BASE_PATH` 同为 `/purplemux`。

### Playwright 验证结果（14/14 通过）

| 验证项 | 结果 |
| --- | --- |
| `GET /purplemux/` 未登录重定向 | 307 → `/purplemux/login` |
| `GET /api/health`（无前缀） | 404 |
| `GET /purplemux/api/health` | 200 |
| 登录页静态资源（script/link src） | 全部带 `/purplemux` 前缀，无越界资源 |
| Service Worker 注册 scope | `http://127.0.0.1:8791/purplemux/`，脚本 `/purplemux/sw.js` |
| `GET /purplemux/notification-history.js` | 200（`importScripts` 相对路径修复生效） |
| `GET /purplemux/sw.js` | 200，源码确认 `importScripts('notification-history.js')` |
| `file-preview` 返回链接 | 无裸 `href="/"`，已带前缀 |
| 登录后进入应用 | `http://127.0.0.1:8791/purplemux/` |
| 页面内 API 请求 | 无根路径 404 |
| WebSocket 连接地址 | `ws://127.0.0.1:8791/purplemux/api/sync`、`.../api/status`（均带前缀） |
| 字体资源（CSS `url(/fonts/...)` 补前缀） | 无 404 |
| `GET /_next/*` WS 升级（无认证） | **401 Unauthorized** |
| `GET /purplemux/_next/*` WS 升级（无认证） | **401 Unauthorized** |

最后两项是本轮安全回归修复的决定性证据：评审指出原 PR 在 `startProd` 中把
`/_next/*` 的 WS 升级放在 `verifyWebSocketAuth` 之前，无会话/令牌即可直通内部
Next 服务器；修复后两种路径均被 401 拦截。

### 附带核对的运行期产物

- `~/.purplemux/base-path` 内容为 `/purplemux`。
- 生成的 `status-hook.sh` / `question-hook.sh` 均读取 `$HOME/.purplemux/base-path`
  并把接口地址拼成 `http://localhost:${PORT}${BASE}/api/...`。

### 未完成与限制（第六轮）

- Electron 桌面端（`main.ts` / `server-launcher.ts` / `app-update-preferences.ts`）
  本轮仍未做实机验证，仅做源码修复与类型检查。

### 第六轮 CI 等价命令复跑

| 命令 | 结果 |
| --- | --- |
| `npx eslint`（全量，等价 `pnpm lint`） | 通过，0 error |
| `npx tsc --noEmit` | 通过（无输出） |
| `npx vitest run`（全量） | 257 文件通过 / 2592 项通过；2 文件（11 项）失败 |
| `npx vitest run terminal-keys-ui terminal-write-queue` | 单独运行 **全部通过** |
| `node --test tests/cli/*.test.cjs` | 174 项全部通过 |

失败的两个文件是 jsdom 交互与 xterm 压测用例，只在并行全量运行时触发 5 秒超时：

- 二者均不 import 本轮改动的任何模块（`terminal-write-queue` 只依赖
  `@/lib/terminal-write-queue` 与 `@xterm/xterm`）；
- 在 `origin/main` 基线 worktree（`/home/wujw/workspace/github/purplemux-improved`，
  `14679fb5`）上单独运行 `terminal-write-queue` 同样通过；
- 单独运行本分支的这两个文件也全部通过。

因此判定为本机负载导致的既有不稳定项，与本轮改动无关。

### 一处构建配置调整

本地子路径部署验证用的临时目录 `.pmux-run/` 会被 `pnpm lint` 扫到
（其内含复制来的 `node_modules` 与 Next 产物，产生 2.6 万个 error）。
已在 `eslint.config.mjs` 的 `globalIgnores` 中加入 `.pmux-run/**`，
并在 `.gitignore` 中忽略该目录——它是本地验证产物，不属于交付内容。

---

# 第七轮：修复后复审 9 项意见的处理结果

## 实施

| 问题 | 处理 |
| --- | --- |
| 21 健康探测无前缀候选 | `lock.ts` 的候选改为 `prefixes.map((p) => `${p}/api/health`)`，与 Electron 两处写法一致；无前缀候选请求 `/api/health`。 |
| 22 超时双重推进回退链 | `lock.ts`、`electron/main.ts`、`electron/server-launcher.ts` 三处为每个请求增加独立的 `advanced` 标志，`timeout` 先 `advance()` 再 `destroy()`，随后的 `error` 为 no-op。 |
| 23 `function` 关键字 | `withBase`、`withoutBase`、`installBasePathShim` 改为箭头函数；WebSocket / EventSource 包装器改为 `class extends NativeWS/NativeES`，可 `new` 且自动继承静态常量。 |
| 24 `.` / `..` 段 | `isUrlSafeBasePath()` 在正则校验后额外拒绝纯 `.` / `..` 段；补 `test/cli` 用例。 |
| 25 测试手抄脚本 | `hook-settings.ts` 导出 `HOOK_SCRIPT_CONTENT`，测试直接写入并执行真实生成的脚本。 |
| 26 `sw.js` 绝对 scope | `scopePath()` 用正则剥掉 scope 的 scheme+host，得到根相对路径：根部署 `/xxx.png`、`/`，子路径 `/purplemux/xxx.png`、`/purplemux/`。 |
| 27 EventSource 静态常量 | 改用 `class extends`，`CONNECTING/OPEN/CLOSED` 由静态继承保留；补断言 `EventSource.OPEN`、`WebSocket.OPEN`。 |
| 28 非字符串 basePath | `read-base-path.cjs` 在字段存在但类型不是字符串时显式告警并忽略该配置；补 CLI 用例。 |
| 29 `withBase` 幂等误判 | `withBase` 只给内部路径加前缀，不再用 `startsWith` 推断；新增 `withBaseOnce` 供 `file-preview` 的 `returnTo` 这类外部来源使用。补 `/api` 同名用例与 `withBaseOnce` 用例。 |

## 验证

| 验证 | 结果 |
| --- | --- |
| `node_modules/.bin/tsc --noEmit` | 通过（无输出） |
| 改动文件 `eslint` | 0 error（`electron/*`、`scripts/*.cjs` 命中忽略规则，仅提示 warning） |
| 相关 vitest（base-path、base-path-shim、notification-worker、hook-settings-base-path） | 4 个文件 22 项通过 |
| `node --test tests/cli/read-base-path.test.cjs` | 11 项通过（新增 `.`/`..` 与类型告警用例） |
| 完整 `vitest run` | 259 个文件通过、2 个跳过；2606 项通过、15 项跳过，无失败 |

## 未完成与限制

- 本轮仍只做源码修复与单元测试，未重新执行 `pnpm build` 与浏览器/Electron 实机验证；
  子路径部署的整体行为在前几轮已实测，本轮改动集中在健康探测、校验与客户端包装器，
  未触及构建与路由结构。
- `readBakedBasePath()` 对 `config.basePath` 非字符串仍跳过（该值由 Next 生成，
  不由用户配置），未加告警。

---

# 第八轮：第二轮复审 10 项意见的处理结果

## 实施

| 问题 | 处理 |
| --- | --- |
| 30 shim 二次加前缀 Next 资源 | 字符串分支与 `withBaseSameOrigin()` 改用 `withBaseOnce()`；`withBase()` 仍只用于内部字面量。补「已带前缀的 `/_next/*.css` 不再改写」用例。 |
| 31 `class extends` 包装内建构造器 | WebSocket / EventSource 改用 `Proxy` 的 `construct` 陷阱 + `Reflect.construct`，每次创建原生实例，静态常量与 `prototype` 透传。补子协议转发断言。 |
| 32 非 purplemux JSON 提前停止 | 三处健康探测改为只有 `app === 'purplemux'` 才判健康，其它 JSON 继续下一个候选。 |
| 33 Electron 未校验 basePath | 新增 `electron/base-path.ts`，`main.ts` 与 `server-launcher.ts` 共用与服务端一致的 URL 安全校验。 |
| 34 launcher 开发期读产物 | `healthPaths()` 在 `NODE_ENV === 'development'` 时跳过构建产物。 |
| 35 草稿缩略图重复编码 | `uploadImageUrlFromAnyPrefix()` 重建前逐段 `decodeURIComponent`，失败时保留原值；补空格、非 ASCII 与旧前缀用例。 |
| 36 scope 带 query/fragment | `scopePath()` 先截掉 `?` / `#` 之后的内容。 |
| 驳回 5 | `removePortFile()` 先删 `port` 再删 `base-path`，hook 脚本以 `port` 存在为前提，不存在「有 port 无前缀」窗口。 |
| 驳回 10 | 页面 origin 恒为 `http(s):`，归一化后等价于 `http↔ws`、`https↔wss` 成对匹配，`https` 页面 + `ws` 不会被视为同源。 |

## 验证

| 验证 | 结果 |
| --- | --- |
| `node_modules/.bin/tsc --noEmit` | 通过（无输出） |
| 改动文件 `eslint` | 0 error（`electron/*` 命中忽略规则，仅提示 warning） |
| `tsup --config electron/tsup.config.ts` | 构建成功，`main.js` / `server-launcher.js` 均包含新增的 `base-path` 模块 |
| 相关 vitest（base-path、base-path-shim、notification-worker、hook-settings-base-path、upload-image-url、attachment-draft） | 6 个文件 35 项通过 |
| `node --test tests/cli/read-base-path.test.cjs` | 11 项通过 |
| 完整 `vitest run`（第一次） | 259 文件通过、2 跳过；2606 项通过、15 跳过，无失败 |
| 完整 `vitest run`（复审修复后） | 257 文件通过、2 跳过、2 文件（11 项）5 秒超时；随后重跑时失败文件集合变化（4 文件 / 13 项），确认是本机负载下的既有不稳定项 |
| 单独重跑 `terminal-keys-ui` / `terminal-write-queue` | 仍偶发 5 秒超时（分别 1 项），与本轮改动无关 |

失败的两个文件是 jsdom 交互与 xterm 64 MiB 压测用例，不 import 本轮任何改动模块，
历轮记录中已多次在本机复现同样的超时，判定为环境性能导致的既有不稳定项。

## 未完成与限制

- 未重新执行 `pnpm build` 与真实浏览器/Electron 实机验证；本轮改动集中在客户端包装器、
  健康探测与配置校验，已用单元测试覆盖，但 `Proxy` 包装在真实浏览器中的行为
  仍建议在下次端到端验证时复核。
- `Proxy` 依赖 ES6，与项目既有目标浏览器一致。

---

# 第九轮：第三轮复审 5 项意见的处理结果

## 实施

| 问题 | 处理 |
| --- | --- |
| 37 新增模块未跟踪 | `electron/base-path.ts` 已 `git add -N`，进入差异与后续提交；提交时需确认为 `A` 状态。 |
| 38 WebSocket 相对地址 | 新增 `resolveWebSocketTarget()`，把解析后的 `http(s):` 映射为 `ws(s):`；补相对地址用例。 |
| 39 CSS 字体地址带引号 | `post-build.js` 的正则兼容无引号与单/双引号三种写法，并保留原引号。 |
| 40 `function` 关键字 | `read-base-path.cjs` 的 5 个函数声明改为箭头函数常量。 |
| 驳回：`new Request(url, request)` | Service Worker 改写请求 URL 的标准写法，undici 实测（含流式 body + duplex）通过；仓库内无调用点传 `Request` 对象。 |

## 验证

| 验证 | 结果 |
| --- | --- |
| `node_modules/.bin/tsc --noEmit` | 通过 |
| 改动文件 `eslint` | 0 error（`scripts/*` 命中忽略规则） |
| `node --check`（post-build.js / read-base-path.cjs / sw.js） | 通过 |
| `vitest run base-path base-path-shim` | 2 个文件 19 项通过 |
| `node --test tests/cli/read-base-path.test.cjs` | 11 项通过 |
| CSS 正则手测 | `url(/fonts/x)`、`url("/fonts/x")`、`url('/fonts/x')` 均正确加前缀，其它路径不变 |

## 第十轮：R1 / R2 回归修复

**规格与实施**。在基线 `40e5353b` 上先更新本需求 `spec.md` 第 37、38 条，再补测试、改实现。
修复前运行四个直接相关的测试文件，33 项通过、8 项失败，其中混合草稿实际返回 `[]`，预检页面写入了双重编码的地址。

- R1：`src/lib/attachment-draft.ts` 先检查对象和四个字段，再判断两种上传地址。`src/lib/upload-image-url.ts`
  安全拒绝非字符串；当前部署的缩略图沿用原值，迁移旧地址时仅对路径段重建编码，并逐字保留 query、fragment。
  `attachment-draft.test.ts` 和 `upload-image-url.test.ts` 覆盖坏记录夹在合法项之间、旧前缀和编码分隔符。
- R2：`src/pages/tools-required.tsx` 将校验后的 `from` 直接传给 `withBase`。
  `src/lib/base-path.ts` 和 `src/lib/session-file-url.ts` 统一站内路径的字符校验，预览返回仍限首页。
  `tools-required.test.ts` 覆盖成功预检后的页面导航，`file-preview.test.ts` 覆盖首页查询和片段的往返。

**本轮自动化检查**

| 命令 | 实际结果 |
| --- | --- |
| `pnpm install` | 成功，安装 Next 16.2.6 |
| `pnpm tsc --noEmit` | 通过 |
| `pnpm lint` | 通过，仅提示 Browserslist 数据过期；改动文件的 ESLint 单独通过 |
| `pnpm exec vitest run tests/unit/lib/{attachment-draft,upload-image-url,tools-required,file-preview,base-path,base-path-shim,require-auth-config,input-message-match}.test.ts` | 8 个文件，77 项全部通过 |
| `pnpm test:cli` | 175 项全部通过，0 跳过 |
| `git diff --check`、`git ls-files --error-unmatch -- .specs/v22/changes/subpath-deployment-review-fixes/spec.md` | 差异格式通过，规格已由 Git 跟踪 |

**浏览器验收**。用 Chromium 访问本机隔离的 Next 16.2.6 Pages Router 测试服务，前缀为 `/purplemux`，
使用工作树中的预检页、文件预览页、前缀 shim 和草稿读取函数。测试服务提供成功的预检响应，并替代鉴权、翻译加载和安装弹窗。

| 输入 | 浏览器实测 |
| --- | --- |
| 外层编码的 `from=/file-preview?file=%2Fuploads%2Fmy%20file.png` | 最终地址 `/purplemux/file-preview?file=%2Fuploads%2Fmy%20file.png`，`file` 读作 `/uploads/my file.png` |
| `from=/file-preview?file=/my file.png#part one` | 最终地址 `/purplemux/file-preview?file=/my%20file.png#part%20one` |
| 协议相对的其他本机端口 | 回到原服务的 `/purplemux` 首页 |
| 真实 localStorage 中两条合法草稿之间夹入 `null`、数字和缺字段对象 | 恢复两条，顺序和元数据正确，旧缩略图恢复为 `/purplemux/api/uploads/b%20c?v=2#part` |

本轮未运行全量 Vitest、生产构建或 Electron 实机验收。浏览器验证覆盖地址和草稿恢复，未加载真实上传文件。
