import { describe, expect, it } from 'vitest';
import {
  NODE_API_VERSION,
  isLocalOnlyApiPath,
  isRemoteProxyPath,
  isRemoteProxyWsPath,
  isValidNodeId,
  normalizeNodeBaseUrl,
  normalizeNodeName,
  normalizeNodeToken,
  toPublicNode,
} from '@/lib/remote-node-protocol';

describe('remote node protocol', () => {
  it('validates node ids', () => {
    expect(isValidNodeId('node_abcdefgh1234')).toBe(true);
    expect(isValidNodeId('node_short')).toBe(false);
    expect(isValidNodeId('other_abcdefgh1234')).toBe(false);
    expect(isValidNodeId(undefined)).toBe(false);
  });

  it('normalizes base urls and rejects unsafe ones', () => {
    expect(normalizeNodeBaseUrl('https://home.ts.net:8022/')).toBe('https://home.ts.net:8022');
    expect(normalizeNodeBaseUrl('http://10.0.0.2:8022')).toBe('http://10.0.0.2:8022');
    expect(normalizeNodeBaseUrl('ftp://home.ts.net')).toBeNull();
    expect(normalizeNodeBaseUrl('https://user:pass@home.ts.net')).toBeNull();
    expect(normalizeNodeBaseUrl('https://home.ts.net/?x=1')).toBeNull();
    expect(normalizeNodeBaseUrl('https://home.ts.net/purple')).toBeNull();
    expect(normalizeNodeBaseUrl('http://169.254.169.254')).toBeNull();
    expect(normalizeNodeBaseUrl('http://metadata.google.internal')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[::ffff:169.254.169.254]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[::ffff:a9fe:a9fe]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[::ffff:0:169.254.169.254]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[64:ff9b::169.254.169.254]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[64:ff9b::a9fe:a9fe]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://metadata.google.internal.:8022')).toBeNull();
    expect(normalizeNodeBaseUrl('http://169.254.169.254.')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[fd00:ec2::254]')).toBeNull();
    expect(normalizeNodeBaseUrl('http://[::1]:8022')).toBe('http://[::1]:8022');
  });

  it('normalizes names and tokens', () => {
    expect(normalizeNodeName('  Home server  ')).toBe('Home server');
    expect(normalizeNodeName('bad\nname')).toBeNull();
    expect(normalizeNodeName('x'.repeat(65))).toBeNull();
    expect(normalizeNodeToken(' abc ')).toBe('abc');
    expect(normalizeNodeToken('abc\n')).toBe('abc');
    expect(normalizeNodeToken('ab\nc')).toBeNull();
    expect(normalizeNodeToken('abc日本語')).toBeNull();
    expect(normalizeNodeToken('abc\x80')).toBe('abc\x80');
    expect(normalizeNodeToken('ab\tc')).toBe('ab\tc');
    expect(normalizeNodeToken('')).toBeNull();
  });

  it('never exposes the token in the public projection', () => {
    const projected = toPublicNode({
      id: 'node_abcdefgh1234',
      name: 'Home',
      baseUrl: 'http://10.0.0.2:8022',
      token: 'super-secret',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(projected.hasToken).toBe(true);
    expect(JSON.stringify(projected)).not.toContain('super-secret');
  });

  it('keeps local-only endpoints out of the proxy', () => {
    expect(isLocalOnlyApiPath('/api/nodes')).toBe(true);
    expect(isLocalOnlyApiPath('/api/nodes/peer-info')).toBe(true);
    expect(isLocalOnlyApiPath('/api/auth/login')).toBe(true);
    expect(isLocalOnlyApiPath('/api/push/subscribe')).toBe(true);
    expect(isLocalOnlyApiPath('/api/status/hook')).toBe(true);
    expect(isLocalOnlyApiPath('/api/tailscale/status')).toBe(true);
    expect(isLocalOnlyApiPath('/api/cli/tabs')).toBe(true);
    expect(isLocalOnlyApiPath('/api/health')).toBe(true);
    expect(isLocalOnlyApiPath('/api/config/locale')).toBe(true);
    expect(isLocalOnlyApiPath('/api/codex/launch-args')).toBe(true);
    expect(isLocalOnlyApiPath('/api/tmux/reset')).toBe(true);
    expect(isLocalOnlyApiPath('/api/preflight/local-runtime')).toBe(true);
    expect(isLocalOnlyApiPath('/api/keybindings')).toBe(true);
    expect(isLocalOnlyApiPath('/api/workspace')).toBe(false);
    expect(isLocalOnlyApiPath('/api/config')).toBe(false);
  });

  it('routes only api paths to the remote node', () => {
    expect(isRemoteProxyPath('/api/workspace')).toBe(true);
    expect(isRemoteProxyPath('/api/nodes')).toBe(false);
    expect(isRemoteProxyPath('/index.html')).toBe(false);
    expect(isRemoteProxyPath('/_next/static/x.js')).toBe(false);
  });

  it('normalizes duplicate/trailing slashes and rejects encoded traversal bypasses', () => {
    expect(isLocalOnlyApiPath('/api//nodes/local-token')).toBe(true);
    expect(isLocalOnlyApiPath('/api/codex/launch-args/')).toBe(true);
    expect(isLocalOnlyApiPath('/api/keybindings/')).toBe(true);
    expect(isRemoteProxyPath('/api//nodes/local-token')).toBe(false);
    expect(isRemoteProxyPath('/api/codex/launch-args/')).toBe(false);
    expect(isRemoteProxyPath('/api/workspace/%2e%2e/nodes/local-token')).toBe(false);
    expect(isRemoteProxyPath('/api/nodes%2flocal-token')).toBe(false);
    expect(isRemoteProxyPath('/api/config/')).toBe(true);
    expect(isRemoteProxyPath('/api//config')).toBe(true);
  });

  it('proxies only the known websocket paths', () => {
    expect(isRemoteProxyWsPath('/api/terminal')).toBe(true);
    expect(isRemoteProxyWsPath('/api/timeline')).toBe(true);
    expect(isRemoteProxyWsPath('/api/sync')).toBe(true);
    expect(isRemoteProxyWsPath('/api/status')).toBe(true);
    expect(isRemoteProxyWsPath('/api/install')).toBe(false);
    expect(isRemoteProxyWsPath('/api/workspace')).toBe(false);
  });

  it('exposes a stable protocol version', () => {
    expect(NODE_API_VERSION).toBe(1);
  });
});
