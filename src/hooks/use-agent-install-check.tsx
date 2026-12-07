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
import { useIsRemoteMode } from '@/hooks/use-remote-node-store';

export type TAgentInstallProvider = 'claude' | 'codex';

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

const fetchRuntimePreflight = async (): Promise<IRuntimePreflightResult | null> => {
  try {
    const res = await fetch('/api/preflight/runtime', { method: 'POST' });
    if (!res.ok) return null;
    return await res.json() as IRuntimePreflightResult;
  } catch {
    return null;
  }
};

export const useAgentInstallCheck = () => {
  const t = useTranslations('toolsRequired');
  const tc = useTranslations('common');
  const isRemote = useIsRemoteMode();
  const [installTarget, setInstallTarget] = useState<IInstallTarget | null>(null);
  const [codexGuideOpen, setCodexGuideOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<IInstallPrompt | null>(null);

  const ensureAgentInstalled = useCallback(async (provider: TAgentInstallProvider): Promise<boolean> => {
    const status = await fetchRuntimePreflight();
    if (!status) {
      setInstallPrompt({
        title: t('preflightFailedTitle'),
        description: t('preflightFailedDescription'),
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
  }, [t, tc, isRemote]);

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
