import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings } from '@shared/constants/settings';
import type { Database } from '../database/connection';
import { SettingsRepository } from '../database/repositories/settings-repository';

const KEY = 'app.settings';

/** Application settings with defaults; listeners react to changes (log level, etc.). */
export class SettingsService {
  private readonly repo: SettingsRepository;
  private cache: AppSettings | null = null;
  private readonly listeners = new Set<(s: AppSettings) => void>();

  constructor(database: Database) {
    this.repo = new SettingsRepository(database.db);
  }

  async get(): Promise<AppSettings> {
    this.cache ??= { ...DEFAULT_SETTINGS, ...sanitizeSettings(await this.repo.get(KEY)) };
    return this.cache;
  }

  /** Applies the valid part of `patch`; invalid fields are ignored. */
  async update(patch: unknown): Promise<AppSettings> {
    const next = { ...(await this.get()), ...sanitizeSettings(patch) };
    await this.repo.set(KEY, next);
    this.cache = next;
    for (const l of this.listeners) l(next);
    return next;
  }

  onChange(listener: (s: AppSettings) => void): void {
    this.listeners.add(listener);
  }
}
