import type { RestoredTab, SettingKey, TabSnapshot } from '@shared/ipc/contract';
import type { Database } from '../database/connection';
import { RequestRepository } from '../database/repositories/request-repository';
import { SettingsRepository } from '../database/repositories/settings-repository';
import { TabRepository } from '../database/repositories/tab-repository';

const MAX_TABS = 100;

/** Open tabs and UI layout that survive restarts. */
export class SessionService {
  private readonly tabs: TabRepository;
  private readonly requests: RequestRepository;
  private readonly settings: SettingsRepository;

  constructor(private readonly database: Database) {
    this.tabs = new TabRepository(database.db);
    this.requests = new RequestRepository(database.db);
    this.settings = new SettingsRepository(database.db);
  }

  /**
   * Loads saved requests for each tab. A tab whose request is gone keeps its draft as an unsaved request,
   * or is dropped when it had no draft.
   */
  async loadTabs(): Promise<RestoredTab[]> {
    const out: RestoredTab[] = [];
    for (const t of await this.tabs.list()) {
      const saved = t.requestId ? ((await this.requests.get(t.requestId)) ?? null) : null;
      if (saved) out.push({ ...t, saved });
      else if (t.draft) out.push({ ...t, requestId: null, saved: null, draft: { ...t.draft, collectionId: null, folderId: null } });
    }
    if (out.length && !out.some((t) => t.isActive)) (out[0] as RestoredTab).isActive = true;
    return out;
  }

  async saveTabs(list: TabSnapshot[]): Promise<void> {
    if (!Array.isArray(list)) throw { code: 'VALIDATION_ERROR', message: 'Invalid tabs' };
    await this.database.db.transaction(() => this.tabs.replaceAll(list.slice(0, MAX_TABS)));
  }

  getSetting(key: SettingKey): Promise<unknown> {
    return this.settings.get(key);
  }

  setSetting(key: SettingKey, value: unknown): Promise<void> {
    return this.settings.set(key, value);
  }
}
