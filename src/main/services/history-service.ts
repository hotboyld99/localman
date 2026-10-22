import type { HistoryQuery } from '@shared/ipc/contract';
import type { HistoryEntry, HistorySummary, Id } from '@shared/types/domain';
import type { Database } from '../database/connection';
import { HistoryRepository } from '../database/repositories/history-repository';
import type { SettingsService } from './settings-service';

export class HistoryService {
  private readonly repo: HistoryRepository;

  constructor(
    database: Database,
    private readonly settings: SettingsService,
  ) {
    this.repo = new HistoryRepository(database.raw);
  }

  /** Inserts an entry, then trims history to the configured limit (null = unlimited). */
  async record(entry: HistoryEntry): Promise<void> {
    this.repo.insert(entry);
    const { historyLimit } = await this.settings.get();
    if (historyLimit !== null) this.repo.prune(historyLimit);
  }

  list(query: HistoryQuery): HistorySummary[] {
    return this.repo.list(query ?? {});
  }

  get(id: Id): HistoryEntry {
    const e = this.repo.get(id);
    if (!e) throw { code: 'NOT_FOUND', message: 'History entry not found' };
    return e;
  }

  delete(id: Id): void {
    this.repo.delete(id);
  }

  clear(): void {
    this.repo.clear();
  }
}
