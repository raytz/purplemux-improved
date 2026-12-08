# Remote Node Chaining

Two purplemux instances can be chained: instance **A** (the one you browse) registers instance **B** as a remote node and proxies B's API and WebSocket traffic. The sidebar of A lists A's own workspaces plus the workspaces of every registered node, and the content area renders exactly one node at a time.

```
Browser ──http/ws──▶ A (custom server) ──http/ws + x-pmux-token──▶ B
                        │                                           │
                        │ pmux-node cookie selects the node        │ tmux / sessions / timeline live here
                        └─ never forwards A's session cookie ────────┘
```

- **Direction**: A connects to B. B never connects back; no tunnel, no relay, no multi-hop (A → B → C is not supported).
- **Credential**: B's `~/.purplemux/cli-token`. The token is stored only in A's server process and on disk (`~/.purplemux/remote-nodes.json`, mode `0600`).
- **Protocol version**: `NODE_API_VERSION = 1` (`src/lib/remote-node-protocol.ts`). Both instances must run a version that supports chaining.

## Requirements on the remote instance (B)

B must run a build that includes the chaining support:

1. The WebSocket handshake accepts the `x-pmux-token` header in addition to the session cookie (`server.ts` → `verifyRequestAuth`).
2. B exposes the read-only peer endpoints `/api/nodes/peer-info` and `/api/nodes/self-overview`.

HTTP endpoints were already reachable with the CLI token through the existing middleware, so no other change is required on B.

B also has to accept A's source address: `networkAccess` must be `localhost`, `tailscale` or `all` accordingly, and A's host must be reachable from B. Self-signed HTTPS certificates are **not** accepted — the first version does not skip certificate verification.

## Registering a node

Settings → **Remote nodes** on A:

| Field | Notes |
| --- | --- |
| Name | Free-form label shown in the sidebar and header badge. |
| Base URL | `http`/`https` only, root path only, no credentials, query or fragment. |
| CLI token | B's `~/.purplemux/cli-token` (Settings → Remote nodes → **Local token** on B, or `cat ~/.purplemux/cli-token`). |

The stored token is never returned to the browser: the list endpoint only reports `hasToken`. **Test** performs a `GET /api/nodes/peer-info` against B and reports the version, protocol version and latency, or a distinct error code:

| Code | Meaning |
| --- | --- |
| `NODE_UNREACHABLE` | Host/port not reachable. |
| `NODE_TIMEOUT` | No answer within the request timeout. |
| `NODE_AUTH_FAILED` | B rejected the token. |
| `NODE_ACCESS_DENIED` | B's source-address access filter rejected A. |
| `NODE_INCOMPATIBLE` | B speaks a different chaining protocol version, or its peer metadata is invalid. |
| `NODE_BAD_RESPONSE` | Unexpected status code, redirect or payload. |

The token is forwarded as an HTTP header value, so it must consist of printable Latin-1 characters (TAB, `\x20`–`\x7e`, `\x80`–`\xff`); other characters are rejected before the node is saved. Base URLs may use an IPv6 literal (`http://[::1]:8022`). Cloud metadata addresses are rejected, including the embedded-IPv4 spellings — IPv4-mapped (`http://[::ffff:169.254.169.254]`), IPv4-translated (`http://[::ffff:0:169.254.169.254]`) and NAT64 (`http://[64:ff9b::169.254.169.254]`) — plus the AWS IPv6 address `fd00:ec2::254`. A trailing dot does not bypass the blocklist (`metadata.google.internal.` is rejected too).

## Switching nodes

- The active node is stored in the `pmux-node` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` over HTTPS). The cookie holds only the node ID — never a token.
- Selecting a node sets the cookie and reloads the page. A full reload keeps the workspace, layout, tab, status and SWR caches of the two instances from mixing.
- Multiple browser tabs stay aligned through `BroadcastChannel` (`pmux-node-channel`) and `/api/nodes/active` revalidation: every authenticated page binds to the node ID it was server-rendered with, and reloads immediately whenever a broadcast or active-node query reports a different node. Unauthenticated pages such as `/login` do not poll `/api/nodes/active`.
- Returning to the local instance clears the cookie and reloads.
- A cookie that points to a deleted or unknown node is cleared on the next load.

## What is proxied

| Request | Handling |
| --- | --- |
| `/api/*` (except the local-only list below) | Proxied to the active node. Method, query and body are preserved; responses are streamed. |
| `/api/terminal`, `/api/timeline`, `/api/sync`, `/api/status` (WebSocket) | Proxied to the active node. Binary and text frames are forwarded unchanged; B's close codes and reasons are passed back to the browser. |
| Page requests, static assets | Always served by A. |

Local-only paths never reach B: `/api/auth*`, `/api/nodes*`, `/api/messages`, `/api/manifest`, `/api/health`, `/api/install`, `/api/codex/launch-args`, `/api/browser-storage`, `/api/app-update`, `/api/push*`, `/api/tailscale*`, `/api/cli*`, `/api/config/locale`, `/api/keybindings`, `/api/tmux/reset`, `/api/preflight/local-runtime`, `/api/status/hook`, `/api/status/statusline`.

`/api/keybindings` stays on A: shortcut bindings are per-machine UI configuration, so editing them in remote mode must change A, not the node being viewed.

`/api/tmux/reset` and `/api/preflight/local-runtime` stay on A: the reset page only resets the instance that serves it, and the "tools required" page diagnoses A — not the remote node — while the agent preflight before a Claude/Codex launch still runs against B, where the agent actually runs.

A's own session is required before anything is forwarded. An unauthenticated proxied request is answered with `401` and never reaches B.

Redirects from B (`301/302/303/307/308`) are not forwarded — they could send the browser straight to B and bypass A — and become `NODE_BAD_RESPONSE`. `304 Not Modified` is passed through.

## Header rules

Request headers forwarded to B:

- removed: `host`, `cookie`, `x-pmux-token`, hop-by-hop headers (`connection`, `keep-alive`, `proxy-*`, `te`, `trailer`, `transfer-encoding`, `upgrade`), and any header named in `Connection:` (`Connection: keep-alive, X-Trace` also drops `X-Trace`)
- added: `x-pmux-token: <B's token>`
- preserved: `accept`, `content-type`, `content-length`, `range`, `if-none-match`, `if-modified-since`, `x-pmux-session`

Response headers returned to the browser:

- removed: `set-cookie` (B must never overwrite A's login state), `www-authenticate`, hop-by-hop headers
- `401` and an auth-type JSON `403` (`error` of `Unauthorized`/`Forbidden`) from B are mapped to `502` with `NODE_AUTH_FAILED`, so the browser does not mistake it for an expired A session and redirect to the login page. A `403` served as `text/plain` is B's source-address filter and maps to `NODE_ACCESS_DENIED` instead. Any other JSON `403` (transcript permissions, path checks, cross-site guards) is forwarded with its original status and message.

WebSocket failures generated by A close the browser socket with application code `4001` and a reason of `node-unreachable`, `node-auth-failed`, `node-access-denied`, `node-timeout`, `node-bad-response`, `node-backpressure` or `node-error`. Transport failures (unreachable, timeout, an upstream socket that dropped) are retried with the usual reconnect ladder; an explicit rejection (invalid token, blocked source address, malformed handshake) is not retried. B's own `1011` (for example a missing terminal session) is forwarded untouched, so the terminal does not auto-restart the session on a node-level failure.

The proxy buffers at most 64 client frames (8 MiB in total) while the upstream handshake is still pending; exceeding either limit closes the connection with `node-backpressure` instead of dropping frames. After the connection is open, forwarding stops with `node-backpressure` once either side's buffered data passes 1 MiB — the same ceiling the local terminal, sync, timeline and status servers use — and the proxy pings the upstream every 30 seconds, closing with `node-timeout` when a pong is missed, so a hung remote process cannot freeze the browser side indefinitely.

HTTP responses have a 600-second idle timeout (reset by any byte from B) in addition to the 5-second connect timeout. Report/LLM endpoints that write nothing until completion therefore work in remote mode as they do locally, while a dead upstream cannot hold a socket open indefinitely.

A failed write is not reported as saved: the client shows an error and re-reads the authoritative configuration. Remote-marked config payloads bypass the local last-write timestamp guard — the two instances' clocks are independent, so ordering B's `updatedAt` against A's would drop newer-than-local updates forever — but they are still ordered against each other, so a delayed response cannot revert a newer sync message from the same node. An explicit `null` clears the appearance field; a missing field keeps the current value.

When A is deployed under a base path (for example `/purplemux`), it strips that prefix before matching proxy paths; the upstream URL is still built from the node's application root.

## API surface

| Endpoint | Purpose |
| --- | --- |
| `GET /api/nodes` | List registered nodes (no tokens). |
| `POST /api/nodes` | Create a node. |
| `PATCH /api/nodes/{nodeId}` | Update a node; an empty token keeps the stored one. |
| `DELETE /api/nodes/{nodeId}` | Delete a node; clears the cookie when it was the active one. |
| `POST /api/nodes/{nodeId}/test` | Connectivity test against B. |
| `POST /api/nodes/select` | Set or clear the active node cookie. |
| `GET /api/nodes/active` | Read the active node. |
- `GET /api/nodes/overview` | Aggregated read-only overview of the local instance and all nodes. Node summaries are cached for 6s (success and failure alike), concurrent requests for the same node share one upstream call, and node create/edit/delete/test immediately invalidate the cached entry. |
| `GET /api/nodes/local-token` | This instance's CLI token (for sharing with a trusted instance). |
| `GET /api/nodes/peer-info` | Peer metadata (`app`, `version`, `apiVersion`, `hostname`). |
| `GET /api/nodes/self-overview` | This instance's own overview summary. |

`GET /api/health` also reports `apiVersion`.

## Remote mode

While a remote node is active:

- The server-side render of `/` loads B's workspaces, config, quick prompts and sidebar items through the proxy, using A's own locale for the translation catalog. A failure yields an empty workspace plus a `remoteError` — the local workspaces are never shown in place of the remote ones. Secondary SSR pages (stats, reports, webview, tools-required) apply the same appearance projection in their `requireAuth` fallback, so a hard refresh does not fall back to A's theme.
- Remote-mode hiding of local-only UI (app update settings, webview layer, external sidebar entries) is driven by the SSR page prop until the active-node query answers, so the first frame is already correct. Pages that do not load remote data themselves receive `activeRemoteNodeId` from the auth guard (the node cookie is HttpOnly).
- Secondary pages fetch the node's appearance with a 1.5-second timeout, so an offline node delays navigation briefly and then renders with A's local appearance.
- Only B's appearance settings cross the boundary: `appTheme`, `terminalTheme`, `customCSS`, `regionTypography`, `fontSize`, `lineHeight`, `lineHeightCustom`, `terminalKeyBar`. A's local config (with its own appearance fields and `updatedAt` stripped) is the base for everything else so unset remote appearance keys never inherit A's theme/CSS and A's clock never seeds the remote timestamp guard. Remote SSR snapshots carry `remote: true, localBase: true` so the client hydrates A's local settings (locale, notifications, auth state) alongside B's appearance; runtime `/api/config` responses and `/api/sync` config messages carry `remote: true` only and never overwrite A's local fields. Changing the language while a node is active persists to A through the local-only `/api/config/locale` endpoint.
- Node names in the aggregated overview come from A's configuration, not from B's self-reported `name` (every instance reports itself as `Local`). Peer initial data (`/api/workspace`, `/api/quick-prompts`, `/api/sidebar-items`) is normalized field by field; a payload with invalid structure becomes `NODE_BAD_RESPONSE` instead of crashing the render.
- Deleting the active node returns the page to the local instance and shows a notice. A temporarily unreadable registry does not clear the selection; only a node that is confirmed absent is removed from the cookie.
- Local-only capabilities are hidden or disabled: app updates, Tailscale, network access scope, web push subscriptions, "open in editor" and the Electron browser panel. The settings tabs for auth, notifications and the agent environment are hidden while a node is active — changing A's password, notification toggles or agent credentials would otherwise write to B. Node management always applies to the local registry.
- External sidebar items (embedded web pages) are hidden in remote mode; the webview layer is not mounted there and clicking one would leave the content area blank.
- If the agent CLI is missing, remote mode points at the remote node instead of running the local installer on A.
- A missing local toolchain (tmux, git) does not block any page in remote mode; the check applies to the instance that runs the agent.
- Web push stays with each instance; B's notifications are not forwarded to A's push subscriptions.
- Logging out of A logs out of A only; there is no way to log out of B from A.

## Limitations

- One active node at a time; the content area never renders two nodes side by side.
- No reverse tunnel, no pairing code, no scoped tokens — the CLI token grants full control of B.
- No A → B → C chaining.
- The structured timeline view is the lossy representation it already is on a single instance (`thinking` blocks are parsed but not rendered, tool output is truncated at 64 KB, history is paginated). The terminal view is the lossless fallback.

## Files

| Path | Role |
| --- | --- |
| `src/lib/remote-node-protocol.ts` | Protocol constants, error codes, routing rules, URL/token validation. |
| `src/lib/remote-nodes.ts` | Registry on disk (`~/.purplemux/remote-nodes.json`). |
| `src/lib/remote-node-client.ts` | Outbound HTTP client with error mapping. |
| `src/lib/remote-node-proxy.ts` | HTTP and WebSocket proxy. |
| `src/lib/remote-node-overview.ts` | Local and remote overview aggregation. |
| `src/lib/remote-node-cookie.ts` | `pmux-node` cookie helpers. |
| `src/lib/remote-node-page.ts` | Server-side initial data for the remote mode. |
| `src/pages/api/nodes/**` | Node management endpoints. |
| `src/pages/api/config/locale.ts` | Local-only locale persistence used in remote mode. |
| `server.ts` | Routing of HTTP and WebSocket requests to the active node. |
