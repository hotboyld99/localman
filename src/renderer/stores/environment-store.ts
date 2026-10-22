import { create } from 'zustand';
import type { Environment, Id, Variable } from '@shared/types/domain';
import { showError } from './toast-store';

interface EnvironmentState {
  environments: Environment[];
  globals: Variable[];
  /** Collection variables, loaded on demand. */
  collectionVars: Record<Id, Variable[]>;

  load(): Promise<void>;
  loadCollection(collectionId: Id): Promise<void>;
  setActive(id: Id | null): Promise<void>;
  create(name: string): Promise<Id | undefined>;
  update(id: Id, patch: { name?: string; variables?: Variable[] }): Promise<boolean>;
  duplicate(id: Id): Promise<void>;
  remove(id: Id): Promise<void>;
  saveGlobals(vars: Variable[]): Promise<boolean>;
  saveCollection(collectionId: Id, vars: Variable[]): Promise<boolean>;
}

async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    showError(err);
    return undefined;
  }
}

export const useEnvironments = create<EnvironmentState>((set, get) => ({
  environments: [],
  globals: [],
  collectionVars: {},

  async load() {
    await attempt(async () => {
      const [environments, globals] = await Promise.all([window.api.environments.list(), window.api.variables.globals()]);
      set({ environments, globals });
    });
  },

  async loadCollection(collectionId) {
    const vars = await attempt(() => window.api.variables.collection(collectionId));
    if (vars) set({ collectionVars: { ...get().collectionVars, [collectionId]: vars } });
  },

  async setActive(id) {
    // Optimistic: the selector updates immediately.
    set({ environments: get().environments.map((e) => ({ ...e, isActive: e.id === id })) });
    await attempt(() => window.api.environments.setActive(id));
  },

  async create(name) {
    const id = await attempt(() => window.api.environments.create(name));
    await get().load();
    return id;
  },

  async update(id, patch) {
    const ok = await attempt(async () => {
      await window.api.environments.update(id, patch);
      return true;
    });
    await get().load();
    return !!ok;
  },

  async duplicate(id) {
    await attempt(() => window.api.environments.duplicate(id));
    await get().load();
  },

  async remove(id) {
    await attempt(() => window.api.environments.delete(id));
    await get().load();
  },

  async saveGlobals(vars) {
    const ok = await attempt(async () => {
      await window.api.variables.saveGlobals(vars);
      return true;
    });
    await get().load();
    return !!ok;
  },

  async saveCollection(collectionId, vars) {
    const ok = await attempt(async () => {
      await window.api.variables.saveCollection(collectionId, vars);
      return true;
    });
    await get().loadCollection(collectionId);
    return !!ok;
  },
}));

export const activeEnvironment = (s: EnvironmentState) => s.environments.find((e) => e.isActive) ?? null;
