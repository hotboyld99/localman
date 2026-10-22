import { asc, eq, isNull, sql } from 'drizzle-orm';
import type { TreeNode } from '@shared/types/domain';
import type { Db } from '../connection';
import { collections } from '../schema';

export type CollectionRow = typeof collections.$inferSelect;

export class CollectionRepository {
  constructor(private readonly db: Db) {}

  async treeNodes(): Promise<TreeNode[]> {
    const rows = await this.db
      .select({ id: collections.id, name: collections.name, sortOrder: collections.sortOrder })
      .from(collections)
      .where(isNull(collections.deletedAt))
      .orderBy(asc(collections.sortOrder));
    return rows.map((r) => ({ kind: 'collection', ...r }));
  }

  get(id: string): Promise<CollectionRow | undefined> {
    return this.db.select().from(collections).where(eq(collections.id, id)).get();
  }

  async insert(row: typeof collections.$inferInsert): Promise<void> {
    await this.db.insert(collections).values(row);
  }

  async nextSortOrder(): Promise<number> {
    const r = await this.db
      .select({ max: sql<number | null>`max(${collections.sortOrder})` })
      .from(collections)
      .get();
    return (r?.max ?? -1) + 1;
  }

  async rename(id: string, name: string, now: number): Promise<void> {
    await this.db.update(collections).set({ name, updatedAt: now }).where(eq(collections.id, id));
  }

  /** Rewrites sort_order so `orderedIds` appear in that order. */
  async reorder(orderedIds: string[]): Promise<void> {
    for (const [i, id] of orderedIds.entries()) {
      await this.db.update(collections).set({ sortOrder: i }).where(eq(collections.id, id));
    }
  }
}
