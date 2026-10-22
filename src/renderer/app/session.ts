import type { UiLayout } from '@shared/ipc/contract';
import { debounce } from '@shared/utils/debounce';
import { useEnvironments } from '../stores/environment-store';
import { useHistory } from '../stores/history-store';
import { useSettings } from '../stores/settings-store';
import { isDirty, useTabs } from '../stores/tabs-store';
import { showError } from '../stores/toast-store';
import { useUi } from '../stores/ui-store';
import { useWorkspace } from '../stores/workspace-store';

const AUTO_SAVE_MS = 500;

/** Loads layout, open tabs and the collection tree. */
export async function restoreSession(): Promise<void> {
  try {
    const [layout, tabs] = await Promise.all([window.api.settings.get('ui.layout'), window.api.tabs.load()]);
    if (layout) {
      useUi.getState().set({
        sidebarWidth: layout.sidebarWidth,
        sidebarSection: layout.sidebarSection,
        requestPaneRatio: layout.requestPaneRatio,
      });
      useWorkspace.setState({ expanded: new Set(layout.expandedIds), selectedId: layout.selectedId });
    }
    useTabs.getState().restore(tabs);
  } catch (err) {
    showError(err);
  }
  await Promise.all([
    useWorkspace.getState().load(),
    useEnvironments.getState().load(),
    useHistory.getState().load(),
    useSettings.getState().load(),
  ]);
}

function currentLayout(): UiLayout {
  const { sidebarWidth, sidebarSection, requestPaneRatio } = useUi.getState();
  const { expanded, selectedId } = useWorkspace.getState();
  return { sidebarWidth, sidebarSection, requestPaneRatio, expandedIds: [...expanded], selectedId };
}

/** Keeps tabs, layout and saved requests in sync with the DB. Returns a cleanup function. */
export function persistSession(): () => void {
  const saveTabs = debounce(() => {
    window.api.tabs.save(useTabs.getState().snapshot()).catch(showError);
  }, 300);
  const saveLayout = debounce(() => {
    window.api.settings.set('ui.layout', currentLayout()).catch(showError);
  }, 500);

  // Auto save: one debounced save per tab whose saved request has unsaved edits.
  const autoSaves = new Map<string, ReturnType<typeof debounce<[]>>>();
  const scheduleAutoSave = () => {
    if (!useSettings.getState().settings.autoSave) return;
    for (const tab of useTabs.getState().tabs) {
      if (!tab.saved || !isDirty(tab)) continue;
      let save = autoSaves.get(tab.id);
      if (!save) {
        const id = tab.id;
        save = debounce(() => void useTabs.getState().save(id), AUTO_SAVE_MS);
        autoSaves.set(id, save);
      }
      save();
    }
  };

  const unsubs = [
    useTabs.subscribe((s, prev) => {
      if (s.tabs === prev.tabs && s.activeId === prev.activeId) return;
      saveTabs();
      if (s.tabs !== prev.tabs) scheduleAutoSave();
    }),
    useUi.subscribe(saveLayout),
    useWorkspace.subscribe((s, prev) => {
      if (s.expanded !== prev.expanded || s.selectedId !== prev.selectedId) saveLayout();
      if (s.nodes !== prev.nodes) useTabs.getState().syncWithTree(s.nodes);
    }),
  ];

  // ponytail: best-effort flush on unload; IPC is fire-and-forget at that point.
  const flush = () => {
    for (const save of autoSaves.values()) save.flush();
    saveTabs.flush();
    saveLayout.flush();
  };
  window.addEventListener('beforeunload', flush);

  return () => {
    unsubs.forEach((u) => u());
    window.removeEventListener('beforeunload', flush);
    flush();
  };
}
