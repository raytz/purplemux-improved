import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { consumeDeletedActiveNode, useRemoteNodeSync } from '@/hooks/use-remote-nodes';
import { useSsrRemoteNodeId } from '@/hooks/use-remote-node-context';

const RemoteNodeStoreSync = () => {
  const ssrNodeId = useSsrRemoteNodeId();
  useRemoteNodeSync(ssrNodeId);
  const t = useTranslations('remoteNodes');

  useEffect(() => {
    if (consumeDeletedActiveNode()) toast.info(t('returnedToLocal'));
  }, [t]);

  return null;
};

export default RemoteNodeStoreSync;
