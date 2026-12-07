import { useTranslations } from 'next-intl';
import { ServerOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reportRemoteNodeError, selectRemoteNode } from '@/hooks/use-remote-nodes';
import type { INodeError } from '@/lib/remote-node-protocol';

const ERROR_KEYS: Record<string, string> = {
  NODE_NOT_FOUND: 'errors.notFound',
  NODE_INVALID_URL: 'errors.invalidUrl',
  NODE_INVALID_NAME: 'errors.invalidName',
  NODE_INVALID_TOKEN: 'errors.invalidToken',
  NODE_LIMIT_REACHED: 'errors.limitReached',
  NODE_UNREACHABLE: 'errors.unreachable',
  NODE_TIMEOUT: 'errors.timeout',
  NODE_AUTH_FAILED: 'errors.authFailed',
  NODE_ACCESS_DENIED: 'errors.accessDenied',
  NODE_INCOMPATIBLE: 'errors.incompatible',
  NODE_BAD_RESPONSE: 'errors.badResponse',
};

interface IRemoteNodeOfflineProps {
  nodeName: string;
  error: INodeError;
}

const RemoteNodeOffline = ({ nodeName, error }: IRemoteNodeOfflineProps) => {
  const t = useTranslations('remoteNodes');
  const tc = useTranslations('common');

  const handleBackToLocal = async () => {
    try {
      await selectRemoteNode(null);
    } catch (requestError) {
      reportRemoteNodeError(requestError);
    }
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
      <ServerOff className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{t('offlineTitle', { name: nodeName })}</p>
      <p className="text-xs text-muted-foreground">
        {error.code} · {t(ERROR_KEYS[error.code] ?? 'errors.unreachable')}
      </p>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => window.location.reload()}>
          {tc('retry')}
        </Button>
        <Button size="sm" variant="outline" onClick={handleBackToLocal}>
          {t('backToLocal')}
        </Button>
      </div>
    </div>
  );
};

export default RemoteNodeOffline;
