import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';
import InstallDialog from '@/components/features/login/install-dialog';
import CodexInstallGuideDialog from '@/components/features/login/codex-install-guide-dialog';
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
import type { IRuntimePreflightResult } from '@/types/preflight';
import { useIsRemoteModeStable } from '@/hooks/use-remote-node-context';
import type { TNodeErrorCode } from '@/lib/remote-node-protocol';

export type TAgentInstallProvider = 'claude' | 'codex';

// Proxy failures of POST /api/preflight/runtime carry the node error code;
// they must be reported against the remote node, not as a local tool problem.
const NODE_ERROR_KEYS: Partial<Record<TNodeErrorCode, string>> = {
  NODE_UNREACHABLE: 'errors.unreachable',
  NODE_TIMEOUT: 'errors.timeout',
  NODE_AUTH_FAILED: 'errors.authFailed',
  NODE_ACCESS_DENIED: 'errors.accessDenied',
  NODE_INCOMPATIBLE: 'errors.incompatible',
  NODE_BAD_RESPONSE: 'errors.badResponse',
};

interface IInstallTarget {
  command: string;
  label: string;
}

interface IInstallPrompt {
  title: string;
  description: string;
  confirmLabel: string;
  action?: 'install' | 'guide';
  command?: string;
  label?: string;
}

const isInstalled = (status: IRuntimePreflightResult, provider: TAgentInstallProvider): boolean =>
  provider === 'codex' ? status.codex.installed : status.claude.installed;

const fetchRuntimePreflight = async (): Promise<{
  result: IRuntimePreflightResult | null;
  nodeCode: TNodeErrorCode | null;
}> => {
  try {
    const res = await fetch('/api/preflight/runtime', { method: 'POST' });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { code?: TNodeErrorCode } | null;
      return { result: null, nodeCode: body?.code ?? null };
    }
    return { result: (await res.json()) as IRuntimePreflightResult, nodeCode: null };
  } catch {
    return { result: null, nodeCode: null };
  }
};

export const useAgentInstallCheck = () => {
  const t = useTranslations('toolsRequired');
  const tc = useTranslations('common');
  const tr = useTranslations('remoteNodes');
  const isRemote = useIsRemoteModeStable();
  const [installTarget, setInstallTarget] = useState<IInstallTarget | null>(null);
  const [codexGuideOpen, setCodexGuideOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<IInstallPrompt | null>(null);

  const ensureAgentInstalled = useCallback(async (provider: TAgentInstallProvider): Promise<boolean> => {
    const { result: status, nodeCode } = await fetchRuntimePreflight();
    if (!status) {
      const nodeErrorKey = nodeCode ? NODE_ERROR_KEYS[nodeCode] : undefined;
      setInstallPrompt({
        title: nodeErrorKey ? tr(nodeErrorKey) : t('preflightFailedTitle'),
        description: nodeErrorKey ? t('nodePreflightFailedDescription') : t('preflightFailedDescription'),
        confirmLabel: tc('close'),
      });
      return false;
    }

    if (isInstalled(status, provider)) return true;

    if (provider === 'codex') {
      setInstallPrompt({
        title: t('codexMissingTitle'),
        description: t('codexMissingDescription'),
        confirmLabel: t('codexInstallGuide'),
        action: 'guide',
      });
      return false;
    }

    // The agent runs on the remote node; installing it here would change the
    // wrong machine.
    if (isRemote) {
      setInstallPrompt({
        title: t('remoteAgentMissingTitle'),
        description: t('remoteAgentMissingDescription'),
        confirmLabel: tc('close'),
      });
      return false;
    }

    if (status.claude.binaryPath) {
      setInstallPrompt({
        title: t('agentPathPromptTitle'),
        description: t('agentPathPromptDescription'),
        confirmLabel: t('fixClaudePath'),
        action: 'install',
        command: 'claude-path',
        label: t('fixClaudePath'),
      });
      return false;
    }

    setInstallPrompt({
      title: t('agentInstallPromptTitle'),
      description: t('agentInstallPromptDescription'),
      confirmLabel: t('installClaude'),
      action: 'install',
      command: 'claude',
      label: t('installClaude'),
    });
    return false;
  }, [t, tc, tr, isRemote]);

  const handlePromptConfirm = useCallback(() => {
    if (!installPrompt?.action) {
      setInstallPrompt(null);
      return;
    }

    if (installPrompt.action === 'guide') {
      setInstallPrompt(null);
      setCodexGuideOpen(true);
      return;
    }

    if (installPrompt.command && installPrompt.label) {
      setInstallTarget({ command: installPrompt.command, label: installPrompt.label });
    }
    setInstallPrompt(null);
  }, [installPrompt]);

  const installDialogs = (
    <>
      <AlertDialog open={!!installPrompt} onOpenChange={(open) => { if (!open) setInstallPrompt(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{installPrompt?.title}</AlertDialogTitle>
            <AlertDialogDescription>{installPrompt?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {installPrompt?.action && (
              <AlertDialogCancel onClick={() => setInstallPrompt(null)}>
                {tc('cancel')}
              </AlertDialogCancel>
            )}
            <AlertDialogAction onClick={handlePromptConfirm}>
              {installPrompt?.confirmLabel ?? tc('confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {installTarget && (
        <InstallDialog
          open
          onOpenChange={() => setInstallTarget(null)}
          command={installTarget.command}
          label={installTarget.label}
          reloadOnClose={false}
        />
      )}
      <CodexInstallGuideDialog open={codexGuideOpen} onOpenChange={setCodexGuideOpen} />
    </>
  );

  return { ensureAgentInstalled, installDialogs };
};
