// Dual-instance acceptance script for remote-node chaining (RN-03..RN-09).
// Usage:
//   A_URL=http://127.0.0.1:<A_PORT> B_URL=http://127.0.0.1:<TUNNEL_PORT> \
//   A_TOKEN=$(cat <A_HOME>/.purplemux/cli-token) B_TOKEN=<B cli token> \
//   AUTH_PASSWORD=<plain password configured on A> [A_HOME=<isolated A home>] \
//   node e2e-dual-instance.mjs
// A and B must run the same build. B may be reached through `ssh -L`.

import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { Socket } from 'node:net';
import { randomBytes } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import path from 'node:path';
import { WebSocket } from 'ws';

const A_URL = process.env.A_URL;
const B_URL = process.env.B_URL;
const A_TOKEN = process.env.A_TOKEN;
const B_TOKEN = process.env.B_TOKEN;
const AUTH_PASSWORD = process.env.AUTH_PASSWORD;
const A_HOME = process.env.A_HOME;

if (!A_URL || !B_URL || !A_TOKEN || !B_TOKEN || !AUTH_PASSWORD) {
  console.error('missing env: A_URL B_URL A_TOKEN B_TOKEN AUTH_PASSWORD');
  process.exit(2);
}

const aOrigin = new URL(A_URL);
const A_HOST = aOrigin.hostname;
const A_PORT = Number(aOrigin.port || 80);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${String(detail).slice(0, 400)}` : ''}`);
};

const request = async (base, path, { method = 'GET', token, cookie, body } = {}) => {
  const headers = {};
  if (token) headers['x-pmux-token'] = token;
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch {}
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  return { status: res.status, json, text, setCookies };
};

const wsConnect = (url, headers) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url, { headers });
  ws.once('open', () => resolve(ws));
  ws.once('error', reject);
});

const frame = (type, payload = Buffer.alloc(0)) => Buffer.concat([Buffer.from([type]), Buffer.from(payload)]);

const collectUntil = (ws, needle, timeoutMs) => new Promise((resolve) => {
  let buffer = '';
  const timer = setTimeout(() => { cleanup(); resolve({ matched: false, buffer }); }, timeoutMs);
  const onMessage = (data, isBinary) => {
    if (!isBinary) return;
    buffer += Buffer.from(data).subarray(1).toString('utf8');
    if (buffer.includes(needle)) { cleanup(); resolve({ matched: true, buffer }); }
  };
  const cleanup = () => { clearTimeout(timer); ws.off('message', onMessage); };
  ws.on('message', onMessage);
});

const waitForAnyFrame = (ws, timeoutMs) => new Promise((resolve) => {
  const timer = setTimeout(() => { cleanup(); resolve(false); }, timeoutMs);
  const onMessage = (_data, isBinary) => { if (isBinary) { cleanup(); resolve(true); } };
  const cleanup = () => { clearTimeout(timer); ws.off('message', onMessage); };
  ws.on('message', onMessage);
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const rawUpgrade = (requestTarget, cookie, holdMs = 0) => new Promise((resolve, reject) => {
  const client = new Socket();
  let data = '';
  const timer = setTimeout(() => { client.destroy(); resolve(data); }, 10000);
  client.on('connect', () => {
    const key = randomBytes(16).toString('base64');
    client.write(
      `GET ${requestTarget} HTTP/1.1\r\nHost: ${A_HOST}:${A_PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nCookie: ${cookie}\r\n\r\n`,
    );
  });
  client.on('data', (chunk) => {
    data += chunk.toString('latin1');
    if (!data.includes('\r\n\r\n')) return;
    clearTimeout(timer);
    const finish = () => { client.destroy(); resolve(data); };
    if (holdMs) setTimeout(finish, holdMs);
    else finish();
  });
  client.on('error', (error) => { clearTimeout(timer); reject(error); });
  client.connect(A_PORT, A_HOST);
});

const rawHttpGet = (requestTarget, cookie) => new Promise((resolve, reject) => {
  const request = httpRequest({
    host: A_HOST,
    port: A_PORT,
    path: requestTarget,
    method: 'GET',
    headers: { host: `${A_HOST}:${A_PORT}`, cookie },
  }, (response) => {
    response.resume();
    response.on('end', () => resolve(response.statusCode ?? 0));
  });
  request.on('error', reject);
  request.end();
});

const main = async () => {
  if (A_HOME) {
    const registry = path.join(A_HOME, '.purplemux', 'remote-nodes.json');
    await chmod(registry, 0o000);
    try {
      const unreadable = await request(A_URL, '/api/nodes/active', { token: A_TOKEN, cookie: 'pmux-node=node_stale000000' });
      check(
        'unreadable registry keeps the node cookie',
        unreadable.status === 200 && unreadable.json?.nodeId === null && !unreadable.setCookies.some((c) => c.startsWith('pmux-node=;')),
        `${unreadable.status} ${unreadable.text} ${unreadable.setCookies.join(' | ')}`,
      );
    } finally {
      await chmod(registry, 0o600);
    }
  }

  const existing = await request(A_URL, '/api/nodes', { token: A_TOKEN });
  for (const n of existing.json?.nodes ?? []) {
    await request(A_URL, `/api/nodes/${n.id}`, { method: 'DELETE', token: A_TOKEN });
  }

  const bHealth = await request(B_URL, '/api/health', { token: B_TOKEN });
  check('B health reachable over ssh tunnel', bHealth.status === 200 && bHealth.json?.app === 'purplemux', JSON.stringify(bHealth.json));

  const aHealth = await request(A_URL, '/api/health');
  check('A health reachable', aHealth.status === 200 && aHealth.json?.apiVersion === 1, JSON.stringify(aHealth.json));

  const created = await request(A_URL, '/api/nodes', { method: 'POST', token: A_TOKEN, body: { name: 'dev-computer', baseUrl: B_URL, token: B_TOKEN } });
  const nodeId = created.json?.node?.id;
  check('create node on A', created.status === 201 && !!nodeId, JSON.stringify(created.json));
  check('create node response omits token', created.status === 201 && !created.text.includes(B_TOKEN));

  const listed = await request(A_URL, '/api/nodes', { token: A_TOKEN });
  check('list nodes on A', listed.status === 200 && listed.json?.nodes?.some((n) => n.id === nodeId));
  check('list nodes never exposes token', !listed.text.includes(B_TOKEN) && !listed.text.includes('"token"'));

  const tested = await request(A_URL, `/api/nodes/${nodeId}/test`, { method: 'POST', token: A_TOKEN });
  check('test connection peer handshake', tested.status === 200 && tested.json?.ok === true && tested.json?.apiVersion === 1, JSON.stringify(tested.json));

  const selected = await request(A_URL, '/api/nodes/select', { method: 'POST', token: A_TOKEN, body: { nodeId } });
  const nodeCookie = selected.setCookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('pmux-node='));
  check('select node sets pmux-node cookie', selected.status === 200 && !!nodeCookie, nodeCookie ?? selected.text);

  const proxyRead = await request(A_URL, '/api/workspace', { token: A_TOKEN, cookie: nodeCookie });
  const bDirect = await request(B_URL, '/api/workspace', { token: B_TOKEN });
  check('proxied GET /api/workspace returns B data', proxyRead.status === 200 && proxyRead.text === bDirect.text, `A=${proxyRead.status} B=${bDirect.status}`);

  const createdWs = await request(A_URL, '/api/workspace', { method: 'POST', token: A_TOKEN, cookie: nodeCookie, body: { name: 'e2e-created' } });
  const createdWsId = createdWs.json?.workspace?.id ?? createdWs.json?.id;
  check('proxied workspace create succeeds', (createdWs.status === 200 || createdWs.status === 201) && !!createdWsId, JSON.stringify(createdWs.json?.workspace ?? createdWs.json).slice(0, 300));
  check('created workspace lives in B home', JSON.stringify(createdWs.json).includes('/tmp/pmux-e2e/b'), JSON.stringify(createdWs.json).slice(0, 300));

  const bAfter = await request(B_URL, '/api/workspace', { token: B_TOKEN });
  check('B registry contains proxied workspace', bAfter.text.includes(createdWsId ?? '__missing__') && bAfter.text.includes('e2e-created'));
  const aLocal = await request(A_URL, '/api/workspace', { token: A_TOKEN });
  check('A local registry unaffected by proxied write', !aLocal.text.includes(createdWsId ?? '__missing__') && !aLocal.text.includes('e2e-created'));

  const overview = await request(A_URL, '/api/nodes/overview', { token: A_TOKEN });
  const remote = overview.json?.nodes?.find((n) => n.id === nodeId);
  check('overview reports node online', overview.status === 200 && remote?.online === true, JSON.stringify(remote));
  check('overview keeps the configured node name', remote?.name === 'dev-computer', String(remote?.name));
  check('overview counts B workspaces', Array.isArray(remote?.workspaces) && remote.workspaces.length >= 1, JSON.stringify(remote?.workspaces));

  const login = await request(A_URL, '/api/auth/login', { method: 'POST', body: { password: AUTH_PASSWORD } });
  const sessionCookie = login.setCookies.map((c) => c.split(';')[0]).find((c) => c.includes('=') && !c.startsWith('pmux-node='));
  check('local login on A issues session', login.status === 200 && !!sessionCookie, `${login.status} ${login.text}`);

  const page = await request(A_URL, '/', { cookie: `${sessionCookie}; ${nodeCookie}` });
  check('SSR page loads with B workspace data', page.status === 200 && page.text.includes('e2e-created'), `status=${page.status}`);
  check('SSR page never embeds B token', !page.text.includes(B_TOKEN));

  await request(A_URL, '/api/config', { method: 'PATCH', token: A_TOKEN, body: { locale: 'zh-CN' } });
  await request(B_URL, '/api/config', { method: 'PATCH', token: B_TOKEN, body: { locale: 'en' } });
  const localePatch = await request(A_URL, '/api/config/locale', { method: 'PATCH', token: A_TOKEN, cookie: nodeCookie, body: { locale: 'ja' } });
  check('locale change is accepted while a node is active', localePatch.status === 200 && localePatch.json?.locale === 'ja', `${localePatch.status} ${localePatch.text}`);
  const aConfig = await request(A_URL, '/api/config', { token: A_TOKEN });
  check('locale change persists to A', aConfig.json?.locale === 'ja', String(aConfig.json?.locale));
  const bConfig = await request(B_URL, '/api/config', { token: B_TOKEN });
  check('locale change does not write B', bConfig.json?.locale === 'en', String(bConfig.json?.locale));
  const proxiedConfig = await request(A_URL, '/api/config', { token: A_TOKEN, cookie: nodeCookie });
  check('proxied config still returns B config', proxiedConfig.json?.locale === 'en', String(proxiedConfig.json?.locale));
  const pageJa = await request(A_URL, '/', { cookie: `${sessionCookie}; ${nodeCookie}` });
  check('SSR remote page uses A locale', pageJa.text.includes('"locale":"ja"'), `status=${pageJa.status}`);

  const legacyServer = createHttpServer((_req, res) => {
    res.statusCode = 404;
    res.end('not found');
  });
  const legacyPort = await listen(legacyServer);
  try {
    const legacy = await request(A_URL, '/api/nodes', {
      method: 'POST',
      token: A_TOKEN,
      body: { name: 'legacy', baseUrl: `http://127.0.0.1:${legacyPort}`, token: 'legacy-token' },
    });
    const legacyId = legacy.json?.node?.id;
    const legacyTest = await request(A_URL, `/api/nodes/${legacyId}/test`, { method: 'POST', token: A_TOKEN });
    check(
      'peer without peer-info reports incompatible',
      legacyTest.status === 200 && legacyTest.json?.ok === false && legacyTest.json?.error?.code === 'NODE_INCOMPATIBLE',
      JSON.stringify(legacyTest.json),
    );
    const legacySelect = await request(A_URL, '/api/nodes/select', { method: 'POST', token: A_TOKEN, body: { nodeId: legacyId } });
    check(
      'peer without peer-info cannot be selected',
      legacySelect.status === 502 && legacySelect.json?.code === 'NODE_INCOMPATIBLE' && !legacySelect.setCookies.some((c) => c.startsWith('pmux-node=')),
      `${legacySelect.status} ${legacySelect.text}`,
    );
    await request(A_URL, `/api/nodes/${legacyId}`, { method: 'DELETE', token: A_TOKEN });
  } finally {
    legacyServer.closeAllConnections?.();
    await new Promise((resolve) => legacyServer.close(resolve));
  }

  const unauth = await request(A_URL, '/api/workspace', { cookie: nodeCookie });
  check('proxied request without A auth is rejected', unauth.status === 401 && unauth.json?.code === 'UNAUTHORIZED', `${unauth.status} ${unauth.text}`);

  const bad = await request(A_URL, '/api/nodes', { method: 'POST', token: A_TOKEN, body: { name: 'bad-token', baseUrl: B_URL, token: 'definitely-wrong-token' } });
  const badId = bad.json?.node?.id;
  const badRead = await request(A_URL, '/api/workspace', { token: A_TOKEN, cookie: `pmux-node=${badId}` });
  check('upstream 401 maps to 502 NODE_AUTH_FAILED', badRead.status === 502 && badRead.json?.code === 'NODE_AUTH_FAILED', `${badRead.status} ${badRead.text}`);
  await request(A_URL, `/api/nodes/${badId}`, { method: 'DELETE', token: A_TOKEN });

  const offline = await request(A_URL, '/api/nodes', { method: 'POST', token: A_TOKEN, body: { name: 'offline', baseUrl: 'http://127.0.0.1:1', token: 'x' } });
  const offlineId = offline.json?.node?.id;
  const offlineRead = await request(A_URL, '/api/workspace', { token: A_TOKEN, cookie: `pmux-node=${offlineId}` });
  check('unreachable node maps to 502 NODE_UNREACHABLE', offlineRead.status === 502 && offlineRead.json?.code === 'NODE_UNREACHABLE', `${offlineRead.status} ${offlineRead.text}`);
  const offlinePage = await request(A_URL, '/', { cookie: `${sessionCookie}; pmux-node=${offlineId}` });
  check('SSR offline page renders instead of crashing', offlinePage.status === 200 && offlinePage.text.length > 0, `status=${offlinePage.status}`);
  await request(A_URL, `/api/nodes/${offlineId}`, { method: 'DELETE', token: A_TOKEN });

  const stalePage = await request(A_URL, '/', { cookie: `${sessionCookie}; pmux-node=node_unknown00000` });
  check('stale node cookie is cleared on SSR', stalePage.status === 200 && stalePage.setCookies.some((c) => c.startsWith('pmux-node=;') && c.includes('Max-Age=0')), stalePage.setCookies.join(' | '));

  let evilConnections = 0;
  const evilServer = createHttpServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('evil');
  });
  evilServer.on('connection', () => { evilConnections += 1; });
  const evilPort = await listen(evilServer);
  try {
    const upgradeResponse = await rawUpgrade(
      `http://127.0.0.1:${evilPort}/api/sync`,
      `${sessionCookie}; ${nodeCookie}`,
      1000,
    );
    const httpStatus = await rawHttpGet(`http://127.0.0.1:${evilPort}/api/workspace`, `${sessionCookie}; ${nodeCookie}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    check(
      'absolute-form websocket target keeps the node host',
      upgradeResponse.includes('101') && evilConnections === 0,
      `status=${upgradeResponse.split('\r\n')[0]} evil=${evilConnections}`,
    );
    check(
      'absolute-form HTTP target never reaches the request host',
      evilConnections === 0,
      `status=${httpStatus} evil=${evilConnections}`,
    );
  } finally {
    evilServer.closeAllConnections?.();
    await new Promise((resolve) => evilServer.close(resolve));
  }

  let ws;
  try {
    ws = await wsConnect(`ws://${new URL(A_URL).host}/api/terminal?cols=100&rows=30`, { cookie: nodeCookie, 'x-pmux-token': A_TOKEN });
    check('terminal websocket tunneled through A', ws.readyState === WebSocket.OPEN);
    const attached = await waitForAnyFrame(ws, 15000);
    check('terminal session on B emits initial output', attached);
    const marker = `PMUX_E2E_MARKER_${Date.now()}`;
    ws.send(frame(0x02, Buffer.from([0x00, 0x64, 0x00, 0x1e])));
    ws.send(frame(0x05, Buffer.from(`echo ${marker}\r`)));
    const output = await collectUntil(ws, marker, 15000);
    check('terminal input echoed from B tmux', output.matched, output.buffer.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').slice(-300));
    ws.send(frame(0x04));
  } catch (error) {
    check('terminal websocket tunneled through A', false, error instanceof Error ? error.message : String(error));
  } finally {
    if (ws) ws.close();
  }

  const deletedNode = await request(A_URL, `/api/nodes/${nodeId}`, { method: 'DELETE', token: A_TOKEN, cookie: nodeCookie });
  check(
    'deleting the active node clears its cookie',
    deletedNode.status === 200 && deletedNode.setCookies.some((c) => c.startsWith('pmux-node=;') && c.includes('Max-Age=0')),
    deletedNode.setCookies.join(' | '),
  );
  const afterDelete = await request(A_URL, '/api/workspace', { token: A_TOKEN, cookie: nodeCookie });
  check(
    'deleted active node falls back to A',
    afterDelete.status === 200 && !afterDelete.text.includes('e2e-created'),
    `status=${afterDelete.status}`,
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\nRESULT ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length === 0 ? 0 : 1);
};

main().catch((error) => { console.error('E2E crashed:', error); process.exit(2); });
