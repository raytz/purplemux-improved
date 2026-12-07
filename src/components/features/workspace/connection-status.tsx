import { useTranslations } from 'next-intl';
import { WifiOff, RefreshCw } from 'lucide-react';
import Spinner from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { reloadForReconnectRecovery } from '@/lib/ws-reload-recovery';
import type { TConnectionStatus, TDisconnectReason } from '@/types/terminal';

interface IConnectionStatusProps {
  status: TConnectionStatus;
  retryCount: number;
  disconnectReason: TDisconnectReason;
  onReconnect: () => void;
}

const NODE_REASON_KEYS: Partial<Record<Exclude<TDisconnectReason, null>, string>> = {
  'node-unreachable': 'nodeUnreachable',
  'node-auth-failed': 'nodeAuthFailed',
  'node-access-denied': 'nodeAccessDenied',
  'node-timeout': 'nodeTimeout',
  'node-bad-response': 'nodeBadResponse',
  'node-backpressure': 'nodeBackpressure',
  'node-error': 'nodeError',
};

const ConnectionStatus = ({
  status,
  retryCount,
  disconnectReason,
  onReconnect,
}: IConnectionStatusProps) => {
  const t = useTranslations('connection');
  const tc = useTranslations('common');
  const isVisible = status !== 'connected' && status !== 'session-ended';
  const shouldReload = disconnectReason === 'reconnect-exhausted';

  return (
    <div
      className={cn(
        'absolute top-3 right-3 z-10 flex items-center gap-2 rounded-md bg-terminal-bg/90 px-3 py-2 text-sm transition-opacity duration-150',
        isVisible ? 'animate-delayed-fade-in-long' : 'pointer-events-none opacity-0',
      )}
    >
      {status === 'connecting' && (
        <>
          <Spinner className="h-3 w-3 text-muted-foreground" />
          <span className="text-muted-foreground">{t('connecting')}</span>
        </>
      )}

      {status === 'reconnecting' && (
        <>
          <Spinner className="h-3 w-3 text-muted-foreground" />
          <span className="text-muted-foreground">
            {t('reconnecting', { count: retryCount, max: 5 })}
          </span>
        </>
      )}

      {status === 'disconnected' && (
        <>
          <WifiOff className="h-4 w-4 text-muted-foreground" />
          <span className="text-muted-foreground">
            {disconnectReason === 'max-connections'
              ? t('maxConnections')
              : disconnectReason === 'pty-error'
                ? t('ptyError')
                : disconnectReason && NODE_REASON_KEYS[disconnectReason]
                  ? t(NODE_REASON_KEYS[disconnectReason]!)
                  : t('disconnected')}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-1 h-7 gap-1 px-2 text-foreground hover:text-foreground"
            onClick={shouldReload ? () => reloadForReconnectRecovery('terminal') : onReconnect}
          >
            <RefreshCw className="h-3 w-3" />
            {shouldReload ? tc('refresh') : t('reconnect')}
          </Button>
        </>
      )}
    </div>
  );
};

export default ConnectionStatus;
