import { asc } from 'drizzle-orm';
import type { TabSnapshot } from '@shared/ipc/contract';
import type { HttpRequest } from '@shared/types/domain';
import type { Db } from '../connection';
import { parseJson } from '../json';
import { tabs } from '../schema';

export class TabRepository {
  constructor(private readonly db: Db) {}

  async list(): Promise<TabSnapshot[]> {
    const rows = await this.db.select().from(tabs).orderBy(asc(tabs.sortOrder));
    return rows.map((r) => ({
      id: r.id,
      requestId: r.requestId,
      draft: parseJson<HttpRequest | null>(r.draft, null),
      isActive: r.isActive,
    }));
  }

  /** Replaces the whole tab set (it is small and always saved as a unit). */
  async replaceAll(list: TabSnapshot[]): Promise<void> {
    await this.db.delete(tabs);
    if (!list.length) return;
    await this.db.insert(tabs).values(
      list.map((t, i) => ({
        id: t.id,
        requestId: t.requestId,
        draft: t.draft ? JSON.stringify(t.draft) : null,
        sortOrder: i,
        isActive: t.isActive,
      })),
    );
  }
}
