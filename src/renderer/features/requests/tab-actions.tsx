import { create } from 'zustand';
import type { Id } from '@shared/types/domain';
import { isDirty, useTabs } from '../../stores/tabs-store';
import { CloseTabDialog } from './CloseTabDialog';
import { SaveRequestDialog } from './SaveRequestDialog';

interface DialogState {
  confirmClose: Id | null;
  saveAs: { tabId: Id; closeAfter: boolean } | null;
}

const useDialogs = create<DialogState>(() => ({ confirmClose: null, saveAs: null }));

/** Cmd+S: saves in place, or asks where to save a new request. */
export function saveTab(id: Id | null, closeAfter = false): void {
  const tab = useTabs.getState().tabs.find((t) => t.id === id);
  if (!tab) return;
  if (!tab.saved) {
    useDialogs.setState({ saveAs: { tabId: tab.id, closeAfter } });
    return;
  }
  void useTabs
    .getState()
    .save(tab.id)
    .then((ok) => ok && closeAfter && useTabs.getState().close(tab.id));
}

/** Cmd+W / ×: closes, asking first when there are unsaved changes. */
export function closeTab(id: Id | null): void {
  const tab = useTabs.getState().tabs.find((t) => t.id === id);
  if (!tab) return;
  if (isDirty(tab)) useDialogs.setState({ confirmClose: tab.id });
  else useTabs.getState().close(tab.id);
}

/** Renders whichever tab dialog is pending. Mount once. */
export function TabDialogs() {
  const { confirmClose, saveAs } = useDialogs();
  const closing = useTabs((s) => s.tabs.find((t) => t.id === confirmClose));

  return (
    <>
      {closing && (
        <CloseTabDialog
          name={closing.draft.name}
          onCancel={() => useDialogs.setState({ confirmClose: null })}
          onDiscard={() => {
            useDialogs.setState({ confirmClose: null });
            useTabs.getState().close(closing.id);
          }}
          onSave={() => {
            useDialogs.setState({ confirmClose: null });
            saveTab(closing.id, true);
          }}
        />
      )}
      {saveAs && (
        <SaveRequestDialog
          tabId={saveAs.tabId}
          onClose={(saved) => {
            useDialogs.setState({ saveAs: null });
            if (saved && saveAs.closeAfter) useTabs.getState().close(saveAs.tabId);
          }}
        />
      )}
    </>
  );
}
