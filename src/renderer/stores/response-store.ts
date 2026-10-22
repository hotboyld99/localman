import { create } from 'zustand';
import type { HttpResponse, Id } from '@shared/types/domain';
import { toAppError, type AppError } from '@shared/types/errors';
import { useEnvironments } from './environment-store';
import { useHistory } from './history-store';
import { useTabs } from './tabs-store';

export type ResponseState =
  | { status: 'sending'; sendId: string; startedAt: number }
  | { status: 'done'; response: HttpResponse }
  | { status: 'error'; error: AppError }
  | { status: 'cancelled' };

interface ResponsesState {
  /** Latest response per tab (kept in memory only). */
  byTab: Record<Id, ResponseState>;
  send(tabId: Id): Promise<void>;
  cancel(tabId: Id): void;
}

async function reloadVariables(collectionId: Id | null): Promise<void> {
  const envs = useEnvironments.getState();
  await envs.load();
  if (collectionId) await envs.loadCollection(collectionId);
}

export const useResponses = create<ResponsesState>((set, get) => {
  const put = (tabId: Id, state: ResponseState) => set({ byTab: { ...get().byTab, [tabId]: state } });

  return {
    byTab: {},

    async send(tabId) {
      const tab = useTabs.getState().tabs.find((t) => t.id === tabId);
      if (!tab || get().byTab[tabId]?.status === 'sending') return;
      const sendId = crypto.randomUUID();
      put(tabId, { status: 'sending', sendId, startedAt: Date.now() });
      const isCurrent = () => {
        const s = get().byTab[tabId];
        return s?.status === 'sending' && s.sendId === sendId;
      };
      try {
        const response = await window.api.http.send(tab.draft, sendId);
        if (isCurrent()) put(tabId, { status: 'done', response });
        // Scripts changed variables: refresh highlighting and the environment editor.
        if (response.variablesChanged) await reloadVariables(tab.draft.collectionId);
      } catch (err) {
        const error = toAppError(err);
        // A failed pre-request script may still have saved variables.
        if (error.code === 'SCRIPT_ERROR') void reloadVariables(tab.draft.collectionId);
        if (isCurrent()) put(tabId, error.code === 'REQUEST_CANCELLED' ? { status: 'cancelled' } : { status: 'error', error });
      }
      void useHistory.getState().load();
    },

    cancel(tabId) {
      const s = get().byTab[tabId];
      if (s?.status !== 'sending') return;
      void window.api.http.cancel(s.sendId);
      put(tabId, { status: 'cancelled' });
    },
  };
});
