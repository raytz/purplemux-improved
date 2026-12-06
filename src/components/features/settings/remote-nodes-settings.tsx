import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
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
import type { INodeTestResult, IRemoteNodePublic, TNodeErrorCode } from '@/lib/remote-node-protocol';

interface INodeFormState {
  id: string | null;
  name: string;
  baseUrl: string;
  token: string;
}

const EMPTY_FORM: INodeFormState = { id: null, name: '', baseUrl: '', token: '' };

const ERROR_KEYS: Record<TNodeErrorCode, string> = {
  NODE_NOT_FOUND: 'errors.notFound',
  NODE_INVALID_URL: 'errors.invalidUrl',
  NODE_INVALID_NAME: 'errors.invalidName',
  NODE_INVALID_TOKEN: 'errors.invalidToken',
  NODE_LIMIT_REACHED: 'errors.limitReached',
  NODE_UNREACHABLE: 'errors.unreachable',
  NODE_TIMEOUT: 'errors.timeout',
  NODE_AUTH_FAILED: 'errors.authFailed',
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
  const [form, setForm] = useState<INodeFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IRemoteNodePublic | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, INodeTestResult>>({});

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
      const result = (await response.json()) as INodeTestResult;
      setTestResults((prev) => ({ ...prev, [node.id]: result }));
      if (result.ok) toast.success(t('testSucceeded'));
      else toast.error(t(ERROR_KEYS[result.error?.code ?? 'NODE_BAD_RESPONSE']));
    } catch {
      toast.error(t('errors.unreachable'));
    } finally {
      setTestingId(null);
    }
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const response = await fetch(isEdit ? `/api/nodes/${form.id}` : '/api/nodes', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name, baseUrl: form.baseUrl, token: form.token }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { code?: TNodeErrorCode } | null;
        toast.error(t(ERROR_KEYS[body?.code ?? 'NODE_BAD_RESPONSE']));
        return;
      }
      toast.success(tc('saved'));
      setForm(null);
      loadNodes();
    } catch {
      toast.error(t('errors.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      const response = await fetch(`/api/nodes/${deleteTarget.id}`, { method: 'DELETE' });
      if (!response.ok) {
        toast.error(t('errors.deleteFailed'));
        return;
      }
      toast.success(tc('saved'));
      setDeleteTarget(null);
      loadNodes();
    } catch {
      toast.error(t('errors.deleteFailed'));
    }
  };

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
            onClick={() => setTokenVisible((prev) => !prev)}
            aria-label={tokenVisible ? t('hideToken') : t('showToken')}
          >
            {tokenVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={handleCopyToken} aria-label={t('copyToken')}>
            {copied ? <Check className="h-4 w-4 text-positive" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground/70">{t('localTokenHint')}</p>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">{t('nodes')}</p>
          <Button size="sm" variant="outline" onClick={() => setForm({ ...EMPTY_FORM })}>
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
                        onClick={() =>
                          setForm({ id: node.id, name: node.name, baseUrl: node.baseUrl, token: '' })
                        }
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

      <Dialog open={form !== null} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? t('editNode') : t('addNode')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="node-name">{t('name')}</Label>
              <Input
                id="node-name"
                value={form?.name ?? ''}
                placeholder={t('namePlaceholder')}
                onChange={(event) => setForm((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="node-base-url">{t('baseUrl')}</Label>
              <Input
                id="node-base-url"
                value={form?.baseUrl ?? ''}
                placeholder={t('baseUrlPlaceholder')}
                onChange={(event) => setForm((prev) => (prev ? { ...prev, baseUrl: event.target.value } : prev))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="node-token">{t('token')}</Label>
              <Input
                id="node-token"
                type="password"
                value={form?.token ?? ''}
                placeholder={t('tokenPlaceholder')}
                onChange={(event) => setForm((prev) => (prev ? { ...prev, token: event.target.value } : prev))}
              />
              {form?.id && <p className="text-xs text-muted-foreground/70">{t('tokenLeaveEmpty')}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Spinner className="h-3.5 w-3.5" /> : null}
              {tc('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteNode')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ui-amber" />
                <span>{t('deleteNodeConfirm')}</span>
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>{tc('delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default RemoteNodesSettings;
