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
| `NODE_INCOMPATIBLE` | B speaks a different chaining protocol version. |
| `NODE_BAD_RESPONSE` | Unexpected status code, redirect or payload. |

## Switching nodes

- The active node is stored in the `pmux-node` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` over HTTPS). The cookie holds only the node ID — never a token.
- Selecting a node sets the cookie and reloads the page. A full reload keeps the workspace, layout, tab, status and SWR caches of the two instances from mixing.
- Multiple browser tabs stay aligned through a `BroadcastChannel` (`pmux-node-channel`): switching in one tab reloads the others.
- Returning to the local instance clears the cookie and reloads.
- A cookie that points to a deleted or unknown node is cleared on the next load.

## What is proxied

| Request | Handling |
| --- | --- |
| `/api/*` (except the local-only list below) | Proxied to the active node. Method, query and body are preserved; responses are streamed. |
| `/api/terminal`, `/api/timeline`, `/api/sync`, `/api/status` (WebSocket) | Proxied to the active node. Binary and text frames, close codes and reasons are forwarded unchanged. |
| Page requests, static assets | Always served by A. |

Local-only paths never reach B: `/api/auth*`, `/api/nodes*`, `/api/messages`, `/api/manifest`, `/api/health`, `/api/install`, `/api/browser-storage`, `/api/app-update`, `/api/push*`, `/api/tailscale*`, `/api/cli*`, `/api/status/hook`, `/api/status/statusline`.

A's own session is required before anything is forwarded. An unauthenticated proxied request is answered with `401` and never reaches B.

## Header rules

Request headers forwarded to B:

- removed: `host`, `cookie`, `x-pmux-token`, and hop-by-hop headers (`connection`, `keep-alive`, `proxy-*`, `te`, `trailer`, `transfer-encoding`, `upgrade`)
- added: `x-pmux-token: <B's token>`
- preserved: `accept`, `content-type`, `content-length`, `range`, `if-none-match`, `if-modified-since`, `x-pmux-session`

Response headers returned to the browser:

- removed: `set-cookie` (B must never overwrite A's login state), `www-authenticate`, hop-by-hop headers
- `401`/`403` from B are mapped to `502` with `NODE_AUTH_FAILED`, so the browser does not mistake it for an expired A session and redirect to the login page.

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
| `GET /api/nodes/overview` | Aggregated read-only overview of the local instance and all nodes. |
| `GET /api/nodes/local-token` | This instance's CLI token (for sharing with a trusted instance). |
| `GET /api/nodes/peer-info` | Peer metadata (`app`, `version`, `apiVersion`, `hostname`). |
| `GET /api/nodes/self-overview` | This instance's own overview summary. |

`GET /api/health` also reports `apiVersion`.

## Remote mode

While a remote node is active:

- The server-side render of `/` loads B's workspaces, config, quick prompts and sidebar items through the proxy, using A's own locale for the translation catalog. B's config only affects appearance settings; runtime config sync from B never changes A's UI language. Changing the language while a node is active persists to A through the local-only `/api/config/locale` endpoint. A failure yields an empty workspace plus a `remoteError` — the local workspaces are never shown in place of the remote ones.
- Node names in the aggregated overview come from A's configuration, not from B's self-reported `name` (every instance reports itself as `Local`).
- Deleting the active node returns the page to the local instance and shows a notice. A temporarily unreadable registry does not clear the selection; only a node that is confirmed absent is removed from the cookie.
- Local-only capabilities are hidden or disabled: app updates, Tailscale, network access scope, web push subscriptions, "open in editor" and the Electron browser panel. Node management always applies to the local registry.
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
