import { useEffect } from 'react';
import { closeTab, saveTab } from '../features/requests/tab-actions';
import { useSearch } from '../features/search/SearchPalette';
import { useSettingsDialog } from '../features/settings/SettingsDialog';
import { useResponses } from '../stores/response-store';
import { useTabs } from '../stores/tabs-store';
import { isMac } from './platform';

/** Global shortcuts. Cmd on macOS, Ctrl elsewhere. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey) return;
      const tabs = useTabs.getState();
      const key = e.key.toLowerCase();
      if (e.key === 'Enter') {
        if (tabs.activeId) void useResponses.getState().send(tabs.activeId);
      } else if (key === 's' && !e.shiftKey) saveTab(tabs.activeId);
      else if (key === 'k' && !e.shiftKey) useSearch.getState().open('global');
      else if (key === 'p' && !e.shiftKey) useSearch.getState().open('quick');
      else if (key === ',') useSettingsDialog.getState().open();
      else if (key === 'n' && !e.shiftKey) tabs.newTab();
      else if (key === 'w' && !e.shiftKey) closeTab(tabs.activeId);
      else return;
      e.preventDefault();
    };
    // Capture phase: Monaco would otherwise consume ⌘↵ (insert line below) before it bubbles.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
