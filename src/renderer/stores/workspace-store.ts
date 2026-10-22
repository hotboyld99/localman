import { create } from 'zustand';
import type { MoveTarget, NodeRef } from '@shared/ipc/contract';
import type { HttpRequest, Id, TreeNode } from '@shared/types/domain';
import { ancestors, buildChildren, type ChildrenMap } from '../features/collections/tree';
import { showError, useToasts } from './toast-store';

const KIND_LABEL: Record<TreeNode['kind'], string> = { collection: 'Collection', folder: 'Folder', request: 'Request' };
const UNDO_WINDOW_MS = 10_000;

interface WorkspaceState {
  nodes: Map<Id, TreeNode>;
  children: ChildrenMap;
  expanded: Set<Id>;
  selectedId: Id | null;
  renamingId: Id | null;
  loaded: boolean;

  load(): Promise<void>;
  toggle(id: Id): void;
  setExpanded(id: Id, open: boolean): void;
  select(id: Id | null): void;
  reveal(id: Id): void;
  startRename(id: Id | null): void;
  /** Updates a request row after a save without reloading the whole tree. */
  patchRequestNode(req: HttpRequest): void;

  createCollection(): Promise<void>;
  createFolder(parent: TreeNode): Promise<void>;
  createRequest(parent: TreeNode): Promise<void>;
  rename(ref: NodeRef, name: string): Promise<void>;
  duplicate(ref: NodeRef): Promise<void>;
  remove(ref: NodeRef): Promise<void>;
  move(ref: NodeRef, target: MoveTarget): Promise<void>;
}

/** Runs a mutation, reloads the tree, reports failures as a toast. */
async function mutate<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    const result = await fn();
    await useWorkspace.getState().load();
    return result;
  } catch (err) {
    showError(err);
    return undefined;
  }
}

function parentOf(n: TreeNode): { collectionId: Id; folderId: Id | null } {
  if (n.kind === 'collection') return { collectionId: n.id, folderId: null };
  if (n.kind === 'folder') return { collectionId: n.collectionId, folderId: n.id };
  return { collectionId: n.collectionId, folderId: n.folderId };
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  nodes: new Map(),
  children: new Map(),
  expanded: new Set(),
  selectedId: null,
  renamingId: null,
  loaded: false,

  async load() {
    try {
      const list = await window.api.workspace.tree();
      set({ nodes: new Map(list.map((n) => [n.id, n])), children: buildChildren(list), loaded: true });
    } catch (err) {
      showError(err);
    }
  },

  toggle(id) {
    get().setExpanded(id, !get().expanded.has(id));
  },

  setExpanded(id, open) {
    const expanded = new Set(get().expanded);
    if (open) expanded.add(id);
    else expanded.delete(id);
    set({ expanded });
  },

  select(id) {
    set({ selectedId: id });
  },

  /** Expands every ancestor and selects the node. */
  reveal(id) {
    const expanded = new Set(get().expanded);
    for (const a of ancestors(get().nodes, id)) expanded.add(a);
    set({ expanded, selectedId: id });
  },

  startRename(id) {
    set({ renamingId: id });
  },

  patchRequestNode(req) {
    const node = get().nodes.get(req.id);
    if (node?.kind !== 'request') return;
    if (node.name === req.name && node.method === req.method && node.url === req.url) return;
    const updated = { ...node, name: req.name, method: req.method, url: req.url };
    const nodes = new Map(get().nodes).set(req.id, updated);
    set({ nodes, children: buildChildren([...nodes.values()]) });
  },

  async createCollection() {
    const id = await mutate(() => window.api.collections.create('New Collection'));
    if (id) set({ selectedId: id, renamingId: id });
  },

  async createFolder(parent) {
    const { collectionId, folderId } = parentOf(parent);
    const id = await mutate(() => window.api.folders.create({ collectionId, parentFolderId: folderId, name: 'New Folder' }));
    if (id) {
      get().reveal(id);
      set({ renamingId: id });
    }
  },

  async createRequest(parent) {
    const { collectionId, folderId } = parentOf(parent);
    const req = await mutate(() => window.api.requests.create({ collectionId, folderId, request: { name: 'New Request' } }));
    if (req) {
      get().reveal(req.id);
      set({ renamingId: req.id });
    }
  },

  async rename(ref, name) {
    set({ renamingId: null });
    const current = get().nodes.get(ref.id);
    if (!name.trim() || current?.name === name.trim()) return;
    await mutate(() => window.api.nodes.rename(ref, name));
  },

  async duplicate(ref) {
    const id = await mutate(() => window.api.nodes.duplicate(ref));
    if (id) get().reveal(id);
  },

  async remove(ref) {
    const ok = await mutate(async () => {
      await window.api.nodes.delete(ref);
      return true;
    });
    if (!ok) return;
    if (get().selectedId === ref.id) set({ selectedId: null });
    useToasts.getState().show(
      {
        kind: 'info',
        message: `${KIND_LABEL[ref.kind]} deleted.`,
        action: { label: 'Undo', run: () => void mutate(() => window.api.nodes.restore(ref)) },
      },
      UNDO_WINDOW_MS,
    );
  },

  async move(ref, target) {
    await mutate(() => window.api.nodes.move(ref, target));
    if (ref.kind !== 'collection') get().reveal(ref.id);
  },
}));
