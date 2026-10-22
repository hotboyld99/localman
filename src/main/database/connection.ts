import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { migrations as allMigrations, type Migration } from './migrations';
import * as schema from './schema';

export type Db = SqliteRemoteDatabase<typeof schema>;

export interface Database {
  /** Typed query builder. Keep transactions free of real async I/O so other IPC calls cannot interleave. */
  db: Db;
  raw: DatabaseSync;
  close(): void;
}

/** Opens (or creates) the database, applies pragmas and pending migrations. Use ':memory:' in tests. */
export function openDatabase(file: string, migrations: Migration[] = allMigrations): Database {
  const raw = new DatabaseSync(file);
  raw.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `);
  runMigrations(raw, migrations);

  const db = drizzle(
    async (sql, params, method) => {
      const stmt = raw.prepare(sql);
      const args = params as SQLInputValue[];
      if (method === 'run') {
        stmt.run(...args);
        return { rows: [] };
      }
      stmt.setReturnArrays(true);
      // drizzle expects one row (array of values) for 'get', an array of rows otherwise.
      return { rows: method === 'get' ? (stmt.get(...args) as unknown as unknown[]) : stmt.all(...args) };
    },
    { schema },
  );

  return { db, raw, close: () => raw.close() };
}

export function schemaVersion(raw: DatabaseSync): number {
  return (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

export function runMigrations(raw: DatabaseSync, migrations: Migration[]): void {
  const current = schemaVersion(raw);
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (m.version <= current) continue;
    raw.exec('BEGIN');
    try {
      raw.exec(m.sql);
      raw.exec(`PRAGMA user_version = ${m.version}`);
      raw.exec('COMMIT');
    } catch (err) {
      raw.exec('ROLLBACK');
      throw new Error(`Migration ${m.version} (${m.name}) failed: ${(err as Error).message}`, { cause: err });
    }
  }
}
