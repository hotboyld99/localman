import { eq } from 'drizzle-orm';
import type { Db } from '../connection';
import { parseJson } from '../json';
import { appSettings } from '../schema';

export class SettingsRepository {
  constructor(private readonly db: Db) {}

  async get(key: string): Promise<unknown> {
    const row = await this.db.select().from(appSettings).where(eq(appSettings.key, key)).get();
    return parseJson<unknown>(row?.value, null);
  }

  async set(key: string, value: unknown): Promise<void> {
    const json = JSON.stringify(value);
    await this.db.insert(appSettings).values({ key, value: json }).onConflictDoUpdate({
      target: appSettings.key,
      set: { value: json },
    });
  }
}
