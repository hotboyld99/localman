import { create } from 'zustand';
import type { HistorySummary, HttpMethod, Id } from '@shared/types/domain';
import { showError } from './toast-store';
import { useTabs } from './tabs-store';

const PAGE = 1000;

interface HistoryState {
  items: HistorySummary[];
  search: string;
  methods: HttpMethod[];
  load(): Promise<void>;
  setSearch(search: string): void;
  toggleMethod(method: HttpMethod): void;
  open(id: Id): Promise<void>;
  remove(id: Id): Promise<void>;
  clear(): Promise<void>;
}

export const useHistory = create<HistoryState>((set, get) => ({
  items: [],
  search: '',
  methods: [],

  async load() {
    try {
      const { search, methods } = get();
      // ponytail: newest 1000 only; add paging if users raise the limit beyond that.
      set({ items: await window.api.history.list({ search, methods, limit: PAGE }) });
    } catch (err) {
      showError(err);
    }
  },

  setSearch(search) {
    set({ search });
    void get().load();
  },

  toggleMethod(method) {
    const methods = get().methods.includes(method) ? get().methods.filter((m) => m !== method) : [...get().methods, method];
    set({ methods });
    void get().load();
  },

  /** Opens the request as it was sent, as a new unsaved tab. */
  async open(id) {
    try {
      const entry = await window.api.history.get(id);
      useTabs.getState().newTab({ ...entry.request, id: crypto.randomUUID(), collectionId: entry.request.collectionId, sortOrder: 0 });
    } catch (err) {
      showError(err);
    }
  },

  async remove(id) {
    await window.api.history.delete(id).catch(showError);
    await get().load();
  },

  async clear() {
    await window.api.history.clear().catch(showError);
    await get().load();
  },
}));
