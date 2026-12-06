import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { consumeDeletedActiveNode, useRemoteNodeSync } from '@/hooks/use-remote-nodes';

const RemoteNodeStoreSync = () => {
  useRemoteNodeSync();
  const t = useTranslations('remoteNodes');

  useEffect(() => {
    if (consumeDeletedActiveNode()) toast.info(t('returnedToLocal'));
  }, [t]);

  return null;
};

export default RemoteNodeStoreSync;
