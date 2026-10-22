import { randomUUID } from 'node:crypto';
import { HTTP_METHODS, type HttpMethod, type HttpRequest, type Id, type RequestAuth, type RequestScripts, type TreeNode } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import { newRequest } from '@shared/utils/new-request';
import type { ImportedCollection } from '@core/importers/types';
import type { CollectionBundle } from '@core/types/bundle';
import type { CreateFolderInput, CreateRequestInput, MoveTarget, NodeRef } from '@shared/ipc/contract';
import type { Database } from '../database/connection';
import { CollectionRepository } from '../database/repositories/collection-repository';
import { FolderRepository } from '../database/repositories/folder-repository';
import { parseJson } from '../database/json';
import { RequestRepository, type SavedRequest } from '../database/repositories/request-repository';
import { TreeRepository, type Parent } from '../database/repositories/tree-repository';

const IMPORT_BATCH = 500;

const notFound = (what: string): AppError => ({ code: 'NOT_FOUND', message: `${what} not found` });
const invalid = (message: string): AppError => ({ code: 'VALIDATION_ERROR', message });

function cleanName(name: unknown): string {
  if (typeof name !== 'string' || !name.trim()) throw invalid('Name is required');
  return name.trim().slice(0, 500);
}

/** Collections / folders / requests: CRUD, duplicate, soft delete + undo, move/reorder. */
export class WorkspaceService {
  private readonly collections: CollectionRepository;
  private readonly folders: FolderRepository;
  private readonly requests: RequestRepository;
  private readonly tree: TreeRepository;
  /** Delete timestamps must be unique: restore matches rows by the exact deleted_at of one delete. */
  private lastDeleteAt = 0;

  constructor(private readonly database: Database) {
    const { db } = database;
    this.collections = new CollectionRepository(db);
    this.folders = new FolderRepository(db);
    this.requests = new RequestRepository(db);
    this.tree = new TreeRepository(database.raw);
  }

  private tx<T>(fn: () => Promise<T>): Promise<T> {
    return this.database.db.transaction(() => fn());
  }

  /** Flat list of every live node; the renderer builds the tree. No request bodies are loaded. */
  async getTree(): Promise<TreeNode[]> {
    const [c, f, r] = await Promise.all([
      this.collections.treeNodes(),
      this.folders.treeNodes(),
      this.requests.treeNodes(),
    ]);
    return [...c, ...f, ...r];
  }

  async createCollection(name: string): Promise<Id> {
    const now = Date.now();
    const id = randomUUID();
    await this.collections.insert({
      id,
      name: cleanName(name),
      sortOrder: await this.collections.nextSortOrder(),
      createdAt: now,
      updatedAt: now,
    });
    return id;
  }

  async createFolder(input: CreateFolderInput): Promise<Id> {
    await this.assertParent(input.collectionId, input.parentFolderId);
    const now = Date.now();
    const id = randomUUID();
    await this.folders.insertMany([
      {
        id,
        collectionId: input.collectionId,
        parentFolderId: input.parentFolderId,
        name: cleanName(input.name),
        sortOrder: this.tree.nextSortOrder({ collectionId: input.collectionId, folderId: input.parentFolderId }),
        createdAt: now,
        updatedAt: now,
      },
    ]);
    return id;
  }

  async createRequest(input: CreateRequestInput): Promise<SavedRequest> {
    await this.assertParent(input.collectionId, input.folderId);
    const parent = { collectionId: input.collectionId, folderId: input.folderId };
    const req = {
      ...newRequest(input.request),
      id: randomUUID(),
      ...parent,
      name: cleanName(input.request?.name ?? 'New Request'),
      sortOrder: this.tree.nextSortOrder(parent),
    };
    this.validateRequest(req);
    await this.tx(() => this.requests.insertMany([req], Date.now()));
    return req;
  }

  async getRequest(id: Id): Promise<SavedRequest> {
    const req = await this.requests.get(id);
    if (!req) throw notFound('Request');
    return req;
  }

  /** Saves editor content. Tree placement (collection, folder, order) is changed only via move(). */
  async saveRequest(req: HttpRequest): Promise<SavedRequest> {
    const current = await this.getRequest(req.id);
    const next: SavedRequest = {
      ...req,
      name: cleanName(req.name),
      collectionId: current.collectionId,
      folderId: current.folderId,
      sortOrder: current.sortOrder,
    };
    this.validateRequest(next);
    await this.tx(() => this.requests.update(next, Date.now()));
    return next;
  }

  /**
   * Inserts an imported collection. Requests go in batches (one transaction each) with a yield in
   * between so progress events flow; if anything fails the partial collection is removed.
   */
  async importCollection(imported: ImportedCollection, onProgress: (done: number) => void): Promise<Id> {
    const now = Date.now();
    const { collection, folders, requests } = imported;
    const id = collection.id;
    for (const r of requests) this.validateRequest(r);
    await this.tx(async () => {
      await this.collections.insert({
        id,
        name: cleanName(collection.name),
        description: collection.description,
        authConfig: JSON.stringify(collection.auth),
        scripts: JSON.stringify(collection.scripts),
        sortOrder: await this.collections.nextSortOrder(),
        createdAt: now,
        updatedAt: now,
      });
      await this.folders.insertMany(
        folders.map((f) => ({
          id: f.id,
          collectionId: id,
          parentFolderId: f.parentFolderId,
          name: f.name.trim() || 'Untitled Folder',
          description: f.description,
          authConfig: JSON.stringify(f.auth),
          scripts: JSON.stringify(f.scripts),
          sortOrder: f.sortOrder,
          createdAt: now,
          updatedAt: now,
        })),
      );
    });
    try {
      for (let i = 0; i < requests.length; i += IMPORT_BATCH) {
        await this.tx(() => this.requests.insertMany(requests.slice(i, i + IMPORT_BATCH).map((r) => ({ ...r, collectionId: id })), now));
        onProgress(Math.min(i + IMPORT_BATCH, requests.length));
        await new Promise((r) => setImmediate(r));
      }
    } catch (err) {
      this.database.raw.prepare('DELETE FROM collections WHERE id = ?').run(id);
      throw err;
    }
    return id;
  }

  /** A live collection with all folders and full requests (variables are added by the caller). */
  async collectionBundle(collectionId: Id): Promise<CollectionBundle> {
    const c = await this.collections.get(collectionId);
    if (!c || c.deletedAt) throw notFound('Collection');
    const folders = await this.folders.listByCollection(collectionId);
    const requests = await this.requests.getMany(await this.requests.liveIds({ collection: collectionId }));
    const live = new Set(folders.map((f) => f.id));
    return {
      collection: {
        id: c.id,
        name: c.name,
        description: c.description,
        auth: parseJson<RequestAuth>(c.authConfig, { type: 'none' }),
        scripts: parseJson<RequestScripts>(c.scripts, {}),
        variables: [],
      },
      folders: folders.map((f) => ({
        id: f.id,
        parentFolderId: f.parentFolderId,
        name: f.name,
        description: f.description,
        auth: parseJson<RequestAuth>(f.authConfig, { type: 'inherit' }),
        scripts: parseJson<RequestScripts>(f.scripts, {}),
        sortOrder: f.sortOrder,
      })),
      // Requests inside a soft-deleted folder are not part of the export.
      requests: requests.filter((r) => !r.folderId || live.has(r.folderId)),
    };
  }

  /** Scripts of the collection, then folders outer → inner (the order Postman runs them in). */
  async scriptChain(collectionId: Id | null, folderId: Id | null): Promise<{ label: string; scripts: RequestScripts }[]> {
    const folders: { label: string; scripts: RequestScripts }[] = [];
    const seen = new Set<Id>();
    for (let id = folderId; id && !seen.has(id); ) {
      seen.add(id);
      const f = await this.folders.get(id);
      if (!f) break;
      folders.unshift({ label: `Folder: ${f.name}`, scripts: parseJson<RequestScripts>(f.scripts, {}) });
      id = f.parentFolderId;
    }
    const c = collectionId ? await this.collections.get(collectionId) : undefined;
    return c ? [{ label: `Collection: ${c.name}`, scripts: parseJson<RequestScripts>(c.scripts, {}) }, ...folders] : folders;
  }

  getContainerScripts(ref: NodeRef): RequestScripts {
    if (ref.kind === 'request') throw invalid('Use requests:save for request scripts');
    const json = this.tree.getColumn(ref.kind, ref.id, 'scripts');
    if (json === undefined) throw notFound(ref.kind === 'collection' ? 'Collection' : 'Folder');
    return parseJson<RequestScripts>(json, {});
  }

  setContainerScripts(ref: NodeRef, scripts: RequestScripts): void {
    this.getContainerScripts(ref);
    const clean: RequestScripts = {};
    if (typeof scripts?.preRequest === 'string' && scripts.preRequest.trim()) clean.preRequest = scripts.preRequest;
    if (typeof scripts?.tests === 'string' && scripts.tests.trim()) clean.tests = scripts.tests;
    if (ref.kind !== 'request') this.tree.setColumn(ref.kind, ref.id, 'scripts', JSON.stringify(clean), Date.now());
  }

  /** Auth configured on the folder chain (nearest first) and then the collection, for 'inherit'. */
  async authChain(collectionId: Id | null, folderId: Id | null): Promise<RequestAuth[]> {
    const chain: RequestAuth[] = [];
    const seen = new Set<Id>();
    for (let id = folderId; id && !seen.has(id); ) {
      seen.add(id);
      const f = await this.folders.get(id);
      if (!f) break;
      chain.push(parseJson<RequestAuth>(f.authConfig, { type: 'inherit' }));
      id = f.parentFolderId;
    }
    const c = collectionId ? await this.collections.get(collectionId) : undefined;
    if (c) chain.push(parseJson<RequestAuth>(c.authConfig, { type: 'none' }));
    return chain;
  }

  getContainerAuth(ref: NodeRef): RequestAuth {
    if (ref.kind === 'request') throw invalid('Requests have no container auth');
    const json = this.tree.getColumn(ref.kind, ref.id, 'auth_config');
    if (json === undefined) throw notFound(ref.kind === 'collection' ? 'Collection' : 'Folder');
    return parseJson<RequestAuth>(json, { type: ref.kind === 'collection' ? 'none' : 'inherit' });
  }

  setContainerAuth(ref: NodeRef, auth: RequestAuth): void {
    if (ref.kind === 'request') throw invalid('Requests have no container auth');
    if (!['none', 'inherit', 'bearer', 'basic', 'apikey'].includes(auth?.type)) throw invalid('Unsupported auth type');
    // A collection is the top of the chain; "inherit" there means no auth.
    const value = ref.kind === 'collection' && auth.type === 'inherit' ? { type: 'none' } : auth;
    this.getContainerAuth(ref);
    this.tree.setColumn(ref.kind, ref.id, 'auth_config', JSON.stringify(value), Date.now());
  }

  async rename(ref: NodeRef, name: string): Promise<void> {
    const clean = cleanName(name);
    const now = Date.now();
    if (ref.kind === 'collection') await this.collections.rename(ref.id, clean, now);
    else if (ref.kind === 'folder') await this.folders.rename(ref.id, clean, now);
    else await this.saveRequest({ ...(await this.getRequest(ref.id)), name: clean });
  }

  async delete(ref: NodeRef): Promise<void> {
    this.lastDeleteAt = Math.max(Date.now(), this.lastDeleteAt + 1);
    const at = this.lastDeleteAt;
    await this.tx(async () => this.tree.softDelete(ref.kind, ref.id, at));
  }

  async restore(ref: NodeRef): Promise<void> {
    const restored = await this.tx(async () => this.tree.restore(ref.kind, ref.id));
    if (!restored) throw notFound('Deleted item');
  }

  /** Restore → Replace: removes every collection (folders, requests, variables cascade). */
  deleteAllCollections(): void {
    this.database.raw.exec('DELETE FROM collections');
  }

  /** Called on startup: soft-deleted items only survive for the session that deleted them. */
  purgeDeleted(): Promise<void> {
    return this.tx(async () => this.tree.purgeDeleted());
  }

  /** Deep-copies a node next to the original. Returns the new node id. */
  async duplicate(ref: NodeRef): Promise<Id> {
    return this.tx(async () => {
      const now = Date.now();
      if (ref.kind === 'request') {
        const src = await this.getRequest(ref.id);
        const copy = { ...src, id: randomUUID(), name: `${src.name} Copy` };
        await this.requests.insertMany([copy], now);
        await this.placeAfter({ collectionId: src.collectionId, folderId: src.folderId }, src.id, 'request', copy.id);
        return copy.id;
      }
      if (ref.kind === 'folder') {
        const src = await this.folders.get(ref.id);
        if (!src) throw notFound('Folder');
        const parent = { collectionId: src.collectionId, folderId: src.parentFolderId };
        const id = await this.copyFolder(src.id, parent, `${src.name} Copy`, now);
        await this.placeAfter(parent, src.id, 'folder', id);
        return id;
      }
      const src = await this.collections.get(ref.id);
      if (!src || src.deletedAt) throw notFound('Collection');
      const id = randomUUID();
      await this.collections.insert({ ...src, id, name: `${src.name} Copy`, createdAt: now, updatedAt: now });
      const order = (await this.collections.treeNodes()).map((c) => c.id).filter((x) => x !== id);
      order.splice(order.indexOf(src.id) + 1, 0, id);
      await this.collections.reorder(order);
      // Top-level children keep their sort_order, so the copy has the same layout.
      for (const s of this.tree.siblings({ collectionId: src.id, folderId: null })) {
        if (s.kind === 'folder') await this.copyFolder(s.id, { collectionId: id, folderId: null }, null, now);
      }
      const reqs = await this.requests.getMany(await this.requests.liveIds({ collectionRoot: src.id }));
      await this.requests.insertMany(
        reqs.map((r) => ({ ...r, id: randomUUID(), collectionId: id })),
        now,
      );
      return id;
    });
  }

  /** Moves a node to `target` parent at `index` among its new siblings (collections: index among collections). */
  async move(ref: NodeRef, target: MoveTarget): Promise<void> {
    await this.tx(async () => {
      if (ref.kind === 'collection') {
        const order = (await this.collections.treeNodes()).map((c) => c.id).filter((id) => id !== ref.id);
        order.splice(clampIndex(target.index, order.length), 0, ref.id);
        await this.collections.reorder(order);
        return;
      }
      await this.assertParent(target.collectionId, target.folderId);
      if (ref.kind === 'folder') {
        if (!(await this.folders.get(ref.id))) throw notFound('Folder');
        if (target.folderId && this.tree.folderSubtree(ref.id).includes(target.folderId)) {
          throw invalid('A folder cannot be moved into itself');
        }
      } else {
        await this.getRequest(ref.id);
      }
      const parent = { collectionId: target.collectionId, folderId: target.folderId };
      this.tree.setParent(ref.kind, ref.id, parent, Date.now());
      const siblings = this.tree.siblings(parent).filter((s) => s.id !== ref.id);
      siblings.splice(clampIndex(target.index, siblings.length), 0, { kind: ref.kind, id: ref.id, sortOrder: 0 });
      this.tree.writeOrder(siblings);
    });
  }

  /** Copies a live folder subtree (folders + requests) under `parent`. Returns the new root folder id. */
  private async copyFolder(srcId: Id, parent: Parent, rename: string | null, now: number): Promise<Id> {
    // folderSubtree is breadth-first, so parents are inserted before children (FK order).
    const rows = await this.folders.getMany(this.tree.folderSubtree(srcId));
    const newIds = new Map<Id, Id>(rows.map((r) => [r.id, randomUUID()]));
    const mapId = (id: Id | null) => (id ? (newIds.get(id) ?? null) : null);
    await this.folders.insertMany(
      rows.map((r) => ({
        ...r,
        id: mapId(r.id) as Id,
        collectionId: parent.collectionId,
        parentFolderId: r.id === srcId ? parent.folderId : mapId(r.parentFolderId),
        name: r.id === srcId && rename ? rename : r.name,
        createdAt: now,
        updatedAt: now,
      })),
    );
    const reqs = await this.requests.getMany(await this.requests.liveIds({ folderIds: [...newIds.keys()] }));
    await this.requests.insertMany(
      reqs.map((r) => ({ ...r, id: randomUUID(), collectionId: parent.collectionId, folderId: mapId(r.folderId) })),
      now,
    );
    return mapId(srcId) as Id;
  }

  /** Puts `newId` right after `sourceId` among the parent's children and renumbers them. */
  private async placeAfter(parent: Parent, sourceId: Id, kind: 'folder' | 'request', newId: Id): Promise<void> {
    const siblings = this.tree.siblings(parent).filter((s) => s.id !== newId);
    siblings.splice(siblings.findIndex((s) => s.id === sourceId) + 1, 0, { kind, id: newId, sortOrder: 0 });
    this.tree.writeOrder(siblings);
  }

  private async assertParent(collectionId: Id, folderId: Id | null): Promise<void> {
    const c = await this.collections.get(collectionId);
    if (!c || c.deletedAt) throw notFound('Collection');
    if (folderId) {
      const f = await this.folders.get(folderId);
      if (!f || f.collectionId !== collectionId) throw notFound('Folder');
    }
  }

  validateRequest(r: HttpRequest): void {
    if (!HTTP_METHODS.includes(r.method as HttpMethod)) throw invalid(`Unsupported method ${String(r.method)}`);
    if (typeof r.url !== 'string') throw invalid('URL must be a string');
    if (!Array.isArray(r.headers) || !Array.isArray(r.params)) throw invalid('Headers and params must be lists');
  }
}

function clampIndex(index: number, length: number): number {
  return Number.isInteger(index) ? Math.max(0, Math.min(index, length)) : length;
}
