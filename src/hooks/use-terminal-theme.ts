import { create } from 'zustand';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { t } from '@/lib/i18n';
import useConfigStore from '@/hooks/use-config-store';
import { getTerminalTheme, TERMINAL_THEMES, DEFAULT_THEME_IDS } from '@/lib/terminal-themes';
import type { ITerminalThemeIds } from '@/lib/terminal-themes';

interface IThemeIdState {
  themeIds: ITerminalThemeIds;
  setTheme: (mode: 'light' | 'dark', id: string) => void;
  hydrate: (ids: Partial<ITerminalThemeIds>) => void;
}

const useThemeIdStore = create<IThemeIdState>((set) => ({
  themeIds: { ...DEFAULT_THEME_IDS },

  setTheme: (mode, id) => {
    set((state) => {
      const next = { ...state.themeIds, [mode]: id };
      fetch('/api/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ terminalTheme: next }),
      })
        .then(async (response) => {
          if (response.ok) return;
          const data = await response.json().catch(() => null);
          throw new Error((data as { error?: string } | null)?.error ?? `HTTP ${response.status}`);
        })
        .catch(() => {
          toast.error(t('settings', 'saveFailed'));
          void useConfigStore.getState().syncConfig();
        });
      return { themeIds: next };
    });
  },

  hydrate: (ids) => {
    set({ themeIds: { ...DEFAULT_THEME_IDS, ...ids } });
  },
}));

export const initTerminalTheme = (theme?: { light: string; dark: string }) => {
  useThemeIdStore.getState().hydrate(theme ?? {});
};

const useTerminalTheme = () => {
  const { resolvedTheme } = useTheme();
  const mode = (resolvedTheme === 'light' ? 'light' : 'dark') as 'light' | 'dark';
  const { themeIds, setTheme } = useThemeIdStore();
  const theme = getTerminalTheme(themeIds[mode]);

  return { mode, themeIds, theme, setTerminalTheme: setTheme, themes: TERMINAL_THEMES };
};

export default useTerminalTheme;
