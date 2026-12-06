import { useState } from 'react';
import { withBase } from "@/lib/base-path";
import { useTranslations } from 'next-intl';
import { LogOut, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import SystemResources from '@/components/layout/system-resources';
import NotificationCenter from '@/components/features/workspace/notification-center';
import { useNotificationCount } from '@/components/features/workspace/notification-sheet';
import EditWorkspaceDialog from '@/components/features/workspace/edit-workspace-dialog';
import RemoteNodeBadge from '@/components/layout/remote-node-badge';

interface IAppHeaderProps {
  onMenuOpen?: () => void;
  workspaceId?: string;
  workspaceName?: string;
}

const handleLogout = async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = withBase('/login');
};

const AppHeader = ({ onMenuOpen, workspaceId, workspaceName }: IAppHeaderProps) => {
  const t = useTranslations('header');
  const tc = useTranslations('common');
  const { attentionCount, busyCount } = useNotificationCount();
  const sessionsBadge = attentionCount + busyCount;
  const [editOpen, setEditOpen] = useState(false);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border bg-background px-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {onMenuOpen && (
          <button
            className="relative flex h-[44px] w-[44px] shrink-0 items-center justify-center text-foreground"
            onClick={onMenuOpen}
            aria-label={t('openMenu')}
          >
            <Menu className="h-5 w-5" />
            {sessionsBadge > 0 && (
              <span className="absolute -right-0.5 top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded bg-[var(--ui-coral)] px-0.5 text-[9px] font-medium leading-none text-white">
                {sessionsBadge}
              </span>
            )}
          </button>
        )}
        {workspaceName && (
          <>
            {workspaceId ? (
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="h-11 min-w-0 truncate rounded px-1 py-0.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {workspaceName}
              </button>
            ) : (
              <span className="truncate text-sm font-medium text-muted-foreground">{workspaceName}</span>
            )}
          </>
        )}
        <RemoteNodeBadge />
      </div>

      <TooltipProvider>
        <div className="flex shrink-0 items-center gap-1">
          <SystemResources mobile />
          <NotificationCenter mobile />
          <AlertDialog>
            <Tooltip>
              <TooltipTrigger
                render={
                  <AlertDialogTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-[44px] w-[44px]"
                        aria-label={tc('logout')}
                      />
                    }
                  />
                }
              >
                <LogOut className="h-4 w-4 text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent>{tc('logout')}</TooltipContent>
            </Tooltip>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{tc('logout')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {tc('logoutConfirm')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                <AlertDialogAction onClick={handleLogout}>{tc('logout')}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TooltipProvider>
      {workspaceId && workspaceName && (
        <EditWorkspaceDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          workspaceId={workspaceId}
          currentName={workspaceName}
        />
      )}
    </header>
  );
};

export default AppHeader;
