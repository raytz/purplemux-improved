import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSWRConfig } from 'swr';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, Check, Copy, Eye, EyeOff, Pencil, Plus, Server, Trash2 } from 'lucide-react';
import Spinner from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { copyToClipboard } from '@/lib/clipboard';
import { broadcastNodeChange, markDeletedActiveNode } from '@/hooks/use-remote-nodes';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import {
  NODE_NAME_MAX_LENGTH,
  NODE_TOKEN_MAX_LENGTH,
  normalizeNodeBaseUrl,
  normalizeNodeName,
  normalizeNodeToken,
  type INodeTestResult,
  type IRemoteNodePublic,
  type TNodeErrorCode,
} from '@/lib/remote-node-protocol';

const nodeFormSchema = z.object({
  name: z.string().trim().refine((value) => normalizeNodeName(value) !== null),
  baseUrl: z.string().trim().refine((value) => normalizeNodeBaseUrl(value) !== null),
  token: z.string().trim().max(NODE_TOKEN_MAX_LENGTH).refine((value) => !value || normalizeNodeToken(value) !== null),
});

type TNodeFormValues = z.infer<typeof nodeFormSchema>;

const ERROR_KEYS: Record<TNodeErrorCode, string> = {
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

const RemoteNodesSettings = () => {
  const t = useTranslations('remoteNodes');
  const tc = useTranslations('common');
  const [nodes, setNodes] = useState<IRemoteNodePublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [localToken, setLocalToken] = useState('');
  const [tokenVisible, setTokenVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IRemoteNodePublic | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, INodeTestResult>>({});
  const activeNodeId = useActiveNodeIdStable();
  const { mutate } = useSWRConfig();

  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<TNodeFormValues>({
    resolver: zodResolver(nodeFormSchema),
    defaultValues: { name: '', baseUrl: '', token: '' },
  });

  const loadNodes = useCallback(async () => {
    try {
      const response = await fetch('/api/nodes', { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error('request failed');
      const data = (await response.json()) as { nodes: IRemoteNodePublic[] };
      setNodes(data.nodes);
    } catch {
      toast.error(t('errors.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadNodes();
    fetch('/api/nodes/local-token', { headers: { accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { token?: string } | null) => {
        if (data?.token) setLocalToken(data.token);
      })
      .catch(() => undefined);
  }, [loadNodes]);

  const handleCopyToken = async () => {
    const ok = await copyToClipboard(localToken);
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleTest = async (node: IRemoteNodePublic) => {
    setTestingId(node.id);
    try {
      const response = await fetch(`/api/nodes/${node.id}/test`, { method: 'POST' });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { code?: TNodeErrorCode } | null;
        const key = body?.code && body.code in ERROR_KEYS ? ERROR_KEYS[body.code] : 'errors.httpStatus';
        toast.error(t(key, { status: response.status }));
        return;
      }
      const result = (await response.json()) as INodeTestResult;
      setTestResults((prev) => ({ ...prev, [node.id]: result }));
      void mutate('/api/nodes/overview');
      if (result.ok) toast.success(t('testSucceeded'));
      else toast.error(t(ERROR_KEYS[result.error?.code ?? 'NODE_BAD_RESPONSE']));
    } catch {
      toast.error(t('errors.unreachable'));
    } finally {
      setTestingId(null);
    }
  };

  const openCreateForm = () => {
    setEditingId(null);
    reset({ name: '', baseUrl: '', token: '' });
    setFormOpen(true);
  };

  const openEditForm = (node: IRemoteNodePublic) => {
    setEditingId(node.id);
    reset({ name: node.name, baseUrl: node.baseUrl, token: '' });
    setFormOpen(true);
  };

  const submitForm = handleSubmit(async (values) => {
    if (!editingId && !values.token) {
      setError('token', { type: 'manual', message: t('errors.invalidToken') });
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingId);
      const response = await fetch(isEdit ? `/api/nodes/${editingId}` : '/api/nodes', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: values.name, baseUrl: values.baseUrl, token: values.token }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { code?: TNodeErrorCode } | null;
        toast.error(t(ERROR_KEYS[body?.code ?? 'NODE_BAD_RESPONSE']));
        return;
      }
      toast.success(tc('saved'));
      setFormOpen(false);
      loadNodes();
      void mutate('/api/nodes/overview');
    } catch {
      toast.error(t('errors.saveFailed'));
    } finally {
      setSaving(false);
    }
  });

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/nodes/${deleteTarget.id}`, { method: 'DELETE' });
      if (!response.ok) {
        toast.error(t('errors.deleteFailed'));
        return;
      }
      const body = (await response.json().catch(() => null)) as { wasActive?: boolean } | null;
      // The cookie, not the client store, decides whether the deleted node was
      // active: the store is null while the active-node query is unresolved.
      if (body?.wasActive) {
        broadcastNodeChange(null);
        markDeletedActiveNode();
        window.location.reload();
        return;
      }
      toast.success(t('deleted'));
      setDeleteTarget(null);
      loadNodes();
      void mutate('/api/nodes/overview');
    } catch {
      toast.error(t('errors.deleteFailed'));
    } finally {
      setDeleting(false);
    }
  };

  const deletingActiveNode = deleteTarget !== null && deleteTarget.id === activeNodeId;

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <p className="text-sm font-medium">{t('localToken')}</p>
        <p className="text-sm text-muted-foreground">{t('localTokenDescription')}</p>
        <div className="flex items-center gap-2">
          <Input
            readOnly
            value={tokenVisible ? localToken : localToken ? '•'.repeat(Math.min(localToken.length, 48)) : ''}
            className="font-mono text-xs"
            aria-label={t('localToken')}
          />
          <Button
            variant="ghost"
            size="icon"
            disabled={!localToken}
            onClick={() => setTokenVisible((prev) => !prev)}
            aria-label={tokenVisible ? t('hideToken') : t('showToken')}
          >
            {tokenVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" disabled={!localToken} onClick={handleCopyToken} aria-label={t('copyToken')}>
            {copied ? <Check className="h-4 w-4 text-positive" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground/70">{t('localTokenHint')}</p>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{t('nodes')}</p>
          <Button size="sm" variant="outline" onClick={openCreateForm}>
            <Plus className="h-3.5 w-3.5" />
            {t('addNode')}
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="h-4 w-4" />
            {tc('loading')}
          </div>
        ) : nodes.length === 0 ? (
          <div className="rounded-md border border-border p-4 text-sm text-muted-foreground">
            {t('nodesEmpty')}
          </div>
        ) : (
          <ul className="space-y-2">
            {nodes.map((node) => {
              const result = testResults[node.id];
              return (
                <li key={node.id} className="rounded-md border border-border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Server className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="truncate text-sm font-medium">{node.name}</span>
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${result ? (result.ok ? 'bg-ui-green' : 'bg-ui-red') : 'bg-muted-foreground/40'}`}
                          aria-hidden="true"
                        />
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{node.baseUrl}</p>
                      {result && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {result.ok
                            ? `${t('version')} ${result.version ?? '-'} · ${t('latency')} ${result.latencyMs}ms`
                            : `${result.error?.code ?? ''} · ${t(ERROR_KEYS[result.error?.code ?? 'NODE_BAD_RESPONSE'])}`}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleTest(node)}
                        disabled={testingId === node.id}
                      >
                        {testingId === node.id ? <Spinner className="h-3.5 w-3.5" /> : null}
                        {t('test')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('editNode')}
                        onClick={() => openEditForm(node)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('deleteNode')}
                        onClick={() => setDeleteTarget(node)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog open={formOpen} onOpenChange={(open) => !open && setFormOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? t('editNode') : t('addNode')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitForm} className="space-y-4">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="node-name">{t('name')}</Label>
                <Input
                  id="node-name"
                  placeholder={t('namePlaceholder')}
                  maxLength={NODE_NAME_MAX_LENGTH}
                  aria-invalid={!!errors.name}
                  {...register('name')}
                />
                {errors.name && (
                  <p role="alert" className="text-xs text-destructive">{t('errors.invalidName')}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="node-base-url">{t('baseUrl')}</Label>
                <Input
                  id="node-base-url"
                  placeholder={t('baseUrlPlaceholder')}
                  aria-invalid={!!errors.baseUrl}
                  {...register('baseUrl')}
                />
                {errors.baseUrl && (
                  <p role="alert" className="text-xs text-destructive">{t('errors.invalidUrl')}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="node-token">{t('token')}</Label>
                <Input
                  id="node-token"
                  type="password"
                  placeholder={t('tokenPlaceholder')}
                  maxLength={NODE_TOKEN_MAX_LENGTH}
                  aria-invalid={!!errors.token}
                  {...register('token')}
                />
                {errors.token && (
                  <p role="alert" className="text-xs text-destructive">{errors.token.message || t('errors.invalidToken')}</p>
                )}
                {editingId && <p className="text-xs text-muted-foreground/70">{t('tokenLeaveEmpty')}</p>}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                {tc('cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner className="h-3.5 w-3.5" /> : null}
                {tc('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteNode')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ui-amber" />
                <span>
                  {t('deleteNodeConfirm')}
                  {deletingActiveNode && (
                    <span className="mt-1 block font-medium text-foreground">{t('deleteActiveNodeHint')}</span>
                  )}
                </span>
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={deleting} onClick={handleDelete}>{tc('delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default RemoteNodesSettings;
