import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { HttpMethod, HttpRequest, KeyValue, RequestAuth, RequestBody, TreeNode } from '@shared/types/domain';
import type { Db } from '../connection';
import { chunk, parseJson } from '../json';
import { requestHeaders, requestParams, requests } from '../schema';

type RequestRow = typeof requests.$inferSelect;

/** A request persisted in the tree always belongs to a collection. */
export type SavedRequest = HttpRequest & { collectionId: string };
type KvRow = typeof requestHeaders.$inferSelect;

const toKv = (r: KvRow): KeyValue => ({
  id: r.id,
  key: r.key,
  value: r.value,
  description: r.description,
  enabled: r.enabled,
});

export function toTreeNode(r: Pick<RequestRow, 'id' | 'collectionId' | 'folderId' | 'name' | 'method' | 'url' | 'sortOrder'>): TreeNode {
  return {
    kind: 'request',
    id: r.id,
    collectionId: r.collectionId,
    folderId: r.folderId,
    name: r.name,
    method: r.method as HttpMethod,
    url: r.url,
    sortOrder: r.sortOrder,
  };
}

export class RequestRepository {
  constructor(private readonly db: Db) {}

  async treeNodes(): Promise<TreeNode[]> {
    const rows = await this.db
      .select({
        id: requests.id,
        collectionId: requests.collectionId,
        folderId: requests.folderId,
        name: requests.name,
        method: requests.method,
        url: requests.url,
        sortOrder: requests.sortOrder,
      })
      .from(requests)
      .where(isNull(requests.deletedAt));
    return rows.map(toTreeNode);
  }

  /** Ids of live requests: directly under the given folders, at a collection's root, or anywhere in a collection. */
  async liveIds(where: { folderIds: string[] } | { collectionRoot: string } | { collection: string }): Promise<string[]> {
    const cond =
      'folderIds' in where
        ? inArray(requests.folderId, where.folderIds)
        : 'collection' in where
          ? eq(requests.collectionId, where.collection)
          : and(eq(requests.collectionId, where.collectionRoot), isNull(requests.folderId));
    const rows = await this.db.select({ id: requests.id }).from(requests).where(and(cond, isNull(requests.deletedAt)));
    return rows.map((r) => r.id);
  }

  async get(id: string): Promise<SavedRequest | undefined> {
    const row = await this.db
      .select()
      .from(requests)
      .where(and(eq(requests.id, id), isNull(requests.deletedAt)))
      .get();
    if (!row) return undefined;
    const [headers, params] = await Promise.all([
      this.db.select().from(requestHeaders).where(eq(requestHeaders.requestId, id)).orderBy(asc(requestHeaders.sortOrder)),
      this.db.select().from(requestParams).where(eq(requestParams.requestId, id)).orderBy(asc(requestParams.sortOrder)),
    ]);
    return this.toDomain(row, headers, params);
  }

  /** Loads full requests for the given ids (used by duplicate/export). */
  async getMany(ids: string[]): Promise<SavedRequest[]> {
    const out: SavedRequest[] = [];
    for (const part of chunk(ids, 500)) {
      const rows = await this.db.select().from(requests).where(inArray(requests.id, part));
      const headers = await this.db.select().from(requestHeaders).where(inArray(requestHeaders.requestId, part));
      const params = await this.db.select().from(requestParams).where(inArray(requestParams.requestId, part));
      const by = (list: KvRow[], id: string) =>
        list.filter((h) => h.requestId === id).sort((a, b) => a.sortOrder - b.sortOrder);
      for (const row of rows) out.push(this.toDomain(row, by(headers, row.id), by(params, row.id)));
    }
    return out;
  }

  async insertMany(list: SavedRequest[], now: number): Promise<void> {
    for (const part of chunk(list)) {
      await this.db.insert(requests).values(part.map((r) => this.toRow(r, now)));
      await this.insertKv(part);
    }
  }

  async update(req: SavedRequest, now: number): Promise<void> {
    const { id, createdAt: _c, ...row } = this.toRow(req, now);
    await this.db.update(requests).set(row).where(eq(requests.id, id));
    await this.db.delete(requestHeaders).where(eq(requestHeaders.requestId, id));
    await this.db.delete(requestParams).where(eq(requestParams.requestId, id));
    await this.insertKv([req]);
  }

  private async insertKv(list: HttpRequest[]): Promise<void> {
    const kv = (r: HttpRequest, items: KeyValue[]) =>
      // Row ids are always fresh: KeyValue ids come from the renderer and are only UI keys.
      items.map((h, i) => ({
        id: randomUUID(),
        requestId: r.id,
        key: h.key,
        value: h.value,
        description: h.description ?? '',
        enabled: h.enabled,
        sortOrder: i,
      }));
    const headers = list.flatMap((r) => kv(r, r.headers));
    const params = list.flatMap((r) => kv(r, r.params));
    for (const part of chunk(headers)) await this.db.insert(requestHeaders).values(part);
    for (const part of chunk(params)) await this.db.insert(requestParams).values(part);
  }

  private toRow(r: SavedRequest, now: number): typeof requests.$inferInsert {
    return {
      id: r.id,
      collectionId: r.collectionId,
      folderId: r.folderId,
      name: r.name,
      method: r.method,
      url: r.url,
      description: r.description,
      authType: r.auth.type,
      authConfig: JSON.stringify(r.auth),
      bodyType: r.body.type,
      body: JSON.stringify(r.body),
      scripts: JSON.stringify(r.scripts),
      settings: JSON.stringify(r.settings),
      sortOrder: r.sortOrder,
      createdAt: now,
      updatedAt: now,
    };
  }

  private toDomain(row: RequestRow, headers: KvRow[], params: KvRow[]): SavedRequest {
    return {
      id: row.id,
      collectionId: row.collectionId,
      folderId: row.folderId,
      name: row.name,
      method: row.method as HttpMethod,
      url: row.url,
      params: params.map(toKv),
      headers: headers.map(toKv),
      auth: parseJson<RequestAuth>(row.authConfig, { type: 'inherit' }),
      body: parseJson<RequestBody>(row.body, { type: 'none' }),
      scripts: parseJson(row.scripts, {}),
      settings: parseJson(row.settings, {}),
      description: row.description,
      sortOrder: row.sortOrder,
    };
  }
}
