import { create } from 'zustand';
import type { RestoredTab, TabSnapshot } from '@shared/ipc/contract';
import type { HttpRequest, Id, TreeNode } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';
import { sameRequestContent } from '@shared/utils/request-equality';
import { showError } from './toast-store';
import { useWorkspace } from './workspace-store';

export interface Tab {
  id: Id;
  /** Saved request backing this tab; null for a never-saved request. */
  saved: HttpRequest | null;
  draft: HttpRequest;
}

export const isDirty = (t: Tab) => !t.saved || !sameRequestContent(t.draft, t.saved);

interface TabsState {
  tabs: Tab[];
  activeId: Id | null;

  restore(list: RestoredTab[]): void;
  snapshot(): TabSnapshot[];
  openRequest(requestId: Id): Promise<void>;
  newTab(init?: Partial<HttpRequest>): void;
  activate(id: Id): void;
  close(id: Id): void;
  closeOthers(id: Id): void;
  duplicate(id: Id): void;
  move(id: Id, toIndex: number): void;
  updateDraft(id: Id, update: (r: HttpRequest) => HttpRequest): void;
  /** Saves a tab that already has a saved request. */
  save(id: Id): Promise<boolean>;
  /** Saves a draft as a new request at the given location. */
  saveAs(id: Id, target: { collectionId: Id; folderId: Id | null; name: string }): Promise<boolean>;
  syncWithTree(nodes: Map<Id, TreeNode>): void;
}

const tabId = () => crypto.randomUUID();

export const useTabs = create<TabsState>((set, get) => {
  const patchTab = (id: Id, patch: (t: Tab) => Tab) =>
    set({ tabs: get().tabs.map((t) => (t.id === id ? patch(t) : t)) });

  return {
    tabs: [],
    activeId: null,

    restore(list) {
      const tabs = list.flatMap((t): Tab[] => {
        const draft = t.draft ?? t.saved;
        return draft ? [{ id: t.id, saved: t.saved, draft }] : [];
      });
      set({ tabs, activeId: list.find((t) => t.isActive)?.id ?? tabs[0]?.id ?? null });
    },

    snapshot() {
      const { tabs, activeId } = get();
      return tabs.map((t) => ({
        id: t.id,
        requestId: t.saved?.id ?? null,
        draft: isDirty(t) ? t.draft : null,
        isActive: t.id === activeId,
      }));
    },

    async openRequest(requestId) {
      const existing = get().tabs.find((t) => t.saved?.id === requestId);
      if (existing) return set({ activeId: existing.id });
      try {
        const saved = await window.api.requests.get(requestId);
        const tab = { id: tabId(), saved, draft: saved };
        set({ tabs: [...get().tabs, tab], activeId: tab.id });
      } catch (err) {
        showError(err);
      }
    },

    newTab(init) {
      const tab = { id: tabId(), saved: null, draft: newRequest(init) };
      set({ tabs: [...get().tabs, tab], activeId: tab.id });
    },

    activate(id) {
      set({ activeId: id });
    },

    close(id) {
      const { tabs, activeId } = get();
      const i = tabs.findIndex((t) => t.id === id);
      const rest = tabs.filter((t) => t.id !== id);
      const nextActive = activeId === id ? (rest[Math.min(i, rest.length - 1)]?.id ?? null) : activeId;
      set({ tabs: rest, activeId: nextActive });
    },

    closeOthers(id) {
      set({ tabs: get().tabs.filter((t) => t.id === id), activeId: id });
    },

    duplicate(id) {
      const src = get().tabs.find((t) => t.id === id);
      if (!src) return;
      const draft = { ...src.draft, id: crypto.randomUUID(), name: `${src.draft.name} Copy` };
      const tab = { id: tabId(), saved: null, draft };
      const tabs = [...get().tabs];
      tabs.splice(tabs.indexOf(src) + 1, 0, tab);
      set({ tabs, activeId: tab.id });
    },

    move(id, toIndex) {
      const tabs = get().tabs.filter((t) => t.id !== id);
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return;
      tabs.splice(Math.max(0, Math.min(toIndex, tabs.length)), 0, tab);
      set({ tabs });
    },

    updateDraft(id, update) {
      patchTab(id, (t) => ({ ...t, draft: update(t.draft) }));
    },

    async save(id) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab?.saved) return false;
      const sent = tab.draft;
      try {
        const saved = await window.api.requests.save({ ...sent, id: tab.saved.id });
        // Keep edits typed while the save was in flight: only the baseline moves.
        patchTab(id, (t) => ({ ...t, saved, draft: t.draft === sent ? saved : t.draft }));
        useWorkspace.getState().patchRequestNode(saved);
        return true;
      } catch (err) {
        showError(err);
        return false;
      }
    },

    async saveAs(id, { collectionId, folderId, name }) {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return false;
      try {
        const saved = await window.api.requests.create({ collectionId, folderId, request: { ...tab.draft, name } });
        patchTab(id, (t) => ({ ...t, saved, draft: saved }));
        await useWorkspace.getState().load();
        useWorkspace.getState().reveal(saved.id);
        return true;
      } catch (err) {
        showError(err);
        return false;
      }
    },

    syncWithTree(nodes) {
      let changed = false;
      const tabs = get().tabs.flatMap((t): Tab[] => {
        if (!t.saved) return [t];
        const node = nodes.get(t.saved.id);
        if (!node || node.kind !== 'request') {
          changed = true;
          // Request deleted: keep unsaved work as a draft, drop clean tabs.
          return isDirty(t) ? [{ ...t, saved: null, draft: { ...t.draft, collectionId: null, folderId: null } }] : [];
        }
        const s = t.saved;
        if (node.name === s.name && node.collectionId === s.collectionId && node.folderId === s.folderId) return [t];
        changed = true;
        const place = { collectionId: node.collectionId, folderId: node.folderId };
        const renamed = node.name !== s.name && t.draft.name === s.name;
        return [
          {
            ...t,
            saved: { ...s, ...place, name: node.name },
            draft: { ...t.draft, ...place, name: renamed ? node.name : t.draft.name },
          },
        ];
      });
      if (!changed) return;
      const activeId = tabs.some((t) => t.id === get().activeId) ? get().activeId : (tabs.at(-1)?.id ?? null);
      set({ tabs, activeId });
    },
  };
});
