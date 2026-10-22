import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { TreeNode } from '@shared/types/domain';
import type { Db } from '../connection';
import { chunk } from '../json';
import { folders } from '../schema';

export type FolderRow = typeof folders.$inferSelect;

export class FolderRepository {
  constructor(private readonly db: Db) {}

  async treeNodes(): Promise<TreeNode[]> {
    const rows = await this.db
      .select({
        id: folders.id,
        collectionId: folders.collectionId,
        parentId: folders.parentFolderId,
        name: folders.name,
        sortOrder: folders.sortOrder,
      })
      .from(folders)
      .where(isNull(folders.deletedAt));
    return rows.map((r) => ({ kind: 'folder', ...r }));
  }

  get(id: string): Promise<FolderRow | undefined> {
    return this.db
      .select()
      .from(folders)
      .where(and(eq(folders.id, id), isNull(folders.deletedAt)))
      .get();
  }

  /** Live folders among `ids`, returned in the same order as `ids`. */
  async getMany(ids: string[]): Promise<FolderRow[]> {
    const rows: FolderRow[] = [];
    for (const part of chunk(ids, 500)) {
      rows.push(...(await this.db.select().from(folders).where(and(inArray(folders.id, part), isNull(folders.deletedAt)))));
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  async listByCollection(collectionId: string): Promise<FolderRow[]> {
    return this.db
      .select()
      .from(folders)
      .where(and(eq(folders.collectionId, collectionId), isNull(folders.deletedAt)));
  }

  async insertMany(rows: (typeof folders.$inferInsert)[]): Promise<void> {
    for (const part of chunk(rows)) await this.db.insert(folders).values(part);
  }

  async rename(id: string, name: string, now: number): Promise<void> {
    await this.db.update(folders).set({ name, updatedAt: now }).where(eq(folders.id, id));
  }
}
