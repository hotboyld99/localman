import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { eq, getTableColumns, getTableName } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { openDatabase, schemaVersion, type Database } from '../../src/main/database/connection';
import { migrations } from '../../src/main/database/migrations';
import * as schema from '../../src/main/database/schema';

let database: Database | undefined;
afterEach(() => database?.close());

const now = Date.now();
const newCollection = (id: string) => ({ id, name: id, createdAt: now, updatedAt: now });

describe('database', () => {
  it('applies all migrations and records the version', () => {
    database = openDatabase(':memory:');
    expect(schemaVersion(database.raw)).toBe(migrations.at(-1)?.version);
  });

  it('drizzle schema matches the migrated tables', () => {
    database = openDatabase(':memory:');
    const tables = Object.values(schema).filter((t: unknown): t is SQLiteTable => t instanceof SQLiteTable);
    for (const table of tables) {
      const name = getTableName(table);
      const dbCols = (database.raw.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[])
        .map((c) => c.name)
        .sort();
      const schemaCols = Object.values(getTableColumns(table))
        .map((c) => c.name)
        .sort();
      expect(schemaCols, name).toEqual(dbCols);
    }
  });

  it('reopening an existing file does not rerun migrations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'localman-db-'));
    try {
      const file = join(dir, 'localman.db');
      const first = openDatabase(file);
      first.raw.prepare("INSERT INTO app_settings VALUES ('k', '1')").run();
      first.close();
      database = openDatabase(file);
      expect(database.raw.prepare('SELECT value FROM app_settings').get()).toEqual({ value: '1' });
    } finally {
      database?.close();
      database = undefined;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rolls back a failing migration', () => {
    const bad = [...migrations, { version: 999, name: 'bad', sql: 'CREATE TABLE x (a); NOT SQL;' }];
    expect(() => openDatabase(':memory:', bad)).toThrow(/Migration 999/);
  });

  it('round-trips rows through drizzle including booleans and nulls', async () => {
    database = openDatabase(':memory:');
    const { db } = database;
    await db.insert(schema.collections).values(newCollection('c1'));
    await db.insert(schema.requests).values({
      id: 'r1',
      collectionId: 'c1',
      name: 'Get users',
      method: 'GET',
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.requestHeaders).values({ id: 'h1', requestId: 'r1', key: 'Accept', enabled: false });

    const header = await db.select().from(schema.requestHeaders).where(eq(schema.requestHeaders.id, 'h1')).get();
    expect(header).toMatchObject({ key: 'Accept', value: '', enabled: false });

    const req = await db.query.requests.findFirst({ where: eq(schema.requests.id, 'r1') });
    expect(req).toMatchObject({ folderId: null, deletedAt: null, body: '{"type":"none"}' });
    expect(await db.select().from(schema.requests).where(eq(schema.requests.id, 'nope')).get()).toBeUndefined();
  });

  it('cascades deletes through foreign keys', async () => {
    database = openDatabase(':memory:');
    const { db } = database;
    await db.insert(schema.collections).values(newCollection('c1'));
    await db.insert(schema.folders).values({ id: 'f1', collectionId: 'c1', name: 'F', createdAt: now, updatedAt: now });
    await db.insert(schema.requests).values({
      id: 'r1',
      collectionId: 'c1',
      folderId: 'f1',
      name: 'R',
      method: 'GET',
      createdAt: now,
      updatedAt: now,
    });
    await db.delete(schema.collections).where(eq(schema.collections.id, 'c1'));
    expect(await db.select().from(schema.requests).all()).toEqual([]);
  });

  it('rolls back a failed transaction', async () => {
    database = openDatabase(':memory:');
    const { db } = database;
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(schema.collections).values(newCollection('c1'));
        await tx.insert(schema.collections).values(newCollection('c1')); // duplicate PK
      }),
    ).rejects.toThrow();
    expect(await db.select().from(schema.collections).all()).toEqual([]);
  });
});
