import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useTerminalWebSocket from '@/hooks/use-terminal-websocket';

vi.mock('react', () => ({
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => void) => { effect(); },
  useLayoutEffect: (effect: () => void) => { effect(); },
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => [initial, vi.fn()],
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('sonner', () => ({ toast: {} }));
vi.mock('@xterm/addon-clipboard', () => ({ ClipboardAddon: vi.fn() }));

class MockWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: MockWebSocket[] = [];
  readyState = 0;
  onopen?: () => void;
  onclose?: (event: { code: number; reason: string }) => void;
  onmessage?: (event: { data: ArrayBuffer }) => void;
  send = vi.fn();
  close = vi.fn(() => { this.readyState = 3; });
  constructor(public url: string) { MockWebSocket.instances.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  serverClose(code: number, reason: string) {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  MockWebSocket.instances = [];
  vi.stubGlobal('WebSocket', MockWebSocket);
  vi.stubGlobal('location', { protocol: 'https:', host: 'terminal.test' });
  vi.stubGlobal('sessionStorage', { getItem: () => 'client', setItem: vi.fn() });
  vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('remote node close handling', () => {
  it('retries after a transient node failure', () => {
    const connection = useTerminalWebSocket({ onData: vi.fn() });
    connection.connect('session');
    const ws = MockWebSocket.instances[0];
    ws.open();

    ws.serverClose(4001, 'node-unreachable');

    vi.advanceTimersByTime(2000);
    expect(MockWebSocket.instances).toHaveLength(2);
  });

  it('does not retry after a rejected token', () => {
    const connection = useTerminalWebSocket({ onData: vi.fn() });
    connection.connect('session');
    const ws = MockWebSocket.instances[0];
    ws.open();

    ws.serverClose(4001, 'node-auth-failed');

    vi.advanceTimersByTime(20000);
    expect(MockWebSocket.instances).toHaveLength(1);
  });
});
