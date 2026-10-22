import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseImportSource, type ImportProgress } from '@core/importers/parse-source';
import { openDatabase, type Database } from '../../src/main/database/connection';
import { plainCipher } from '../../src/main/security/secrets';
import { EnvironmentService } from '../../src/main/services/environment-service';
import { ExportService } from '../../src/main/services/export-service';
import { ImportService } from '../../src/main/services/import-service';
import { SettingsService } from '../../src/main/services/settings-service';
import { WorkspaceService } from '../../src/main/services/workspace-service';

const fixtures = join(__dirname, '../fixtures/postman');
let database: Database;
let ws: WorkspaceService;
let env: EnvironmentService;
let events: ImportProgress[];
let importer: ImportService;
let settings: SettingsService;

beforeEach(() => {
  database = openDatabase(':memory:');
  ws = new WorkspaceService(database);
  env = new EnvironmentService(database, plainCipher);
  events = [];
  settings = new SettingsService(database);
  importer = new ImportService({ workspace: ws, environments: env, settings, parse: parseImportSource, emit: (_id, p) => events.push(p) });
});
afterEach(() => database.close());

describe('ImportService', () => {
  it('analyzes, then imports a collection with folders, requests, auth and variables', async () => {
    const { importId, analysis } = await importer.analyze({ path: join(fixtures, 'auth.json') });
    expect(analysis).toMatchObject({ format: 'Postman Collection v2.1', collections: 1, folders: 1, requests: 6 });
    expect(events.some((e) => e.phase === 'reading')).toBe(true);

    const { collectionIds } = await importer.run(importId);
    const tree = await ws.getTree();
    expect(tree.filter((n) => n.kind === 'request')).toHaveLength(6);
    const [cid] = collectionIds;
    expect(ws.getContainerAuth({ kind: 'collection', id: cid! })).toEqual({ type: 'bearer', token: '{{token}}' });
    const folder = tree.find((n) => n.kind === 'folder')!;
    expect(ws.getContainerAuth({ kind: 'folder', id: folder.id })).toMatchObject({ type: 'basic', username: 'admin' });
    expect(events.at(-1)).toEqual({ phase: 'importing', done: 6, total: 6 });
    await expect(importer.run(importId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('imports collection variables and environments', async () => {
    const vars = await importer.analyze({ path: join(fixtures, 'variables.json') });
    const { collectionIds } = await importer.run(vars.importId);
    expect((await env.collectionVariables(collectionIds[0]!)).map((v) => v.key)).toEqual(['base_url', 'version', 'secret_key', 'old', 'count']);

    const e = await importer.analyze({ path: join(fixtures, 'environment.json') });
    expect(e.analysis).toMatchObject({ format: 'Postman Environment', environments: 1, variables: 3 });
    await importer.run(e.importId);
    expect((await env.list()).map((x) => x.name)).toEqual(['Development']);
  });

  it('accepts pasted JSON text and rejects non-JSON with a clear error', async () => {
    const { analysis } = await importer.analyze({ text: '{"info":{"name":"Pasted"},"item":[]}' });
    expect(analysis.names).toEqual(['Pasted']);
    await expect(importer.analyze({ text: 'wget nope' })).rejects.toThrow(/JSON is invalid/);
    const curl = await importer.analyze({ text: "curl -X POST https://x.dev/login -d '{\"a\":1}'" });
    expect(curl.analysis).toMatchObject({ format: 'cURL', requests: 1, names: ['x.dev/login'] });
    expect((await importer.run(curl.importId)).requests[0]).toMatchObject({ method: 'POST', url: 'https://x.dev/login' });
    expect(await ws.getTree()).toEqual([]);
  });

  it('removes a partially imported collection when inserting fails', async () => {
    const { importId } = await importer.analyze({
      text: JSON.stringify({ info: { name: 'Broken' }, item: [{ name: 'ok', request: { url: 'x' } }] }),
    });
    const original = ws.importCollection.bind(ws);
    ws.importCollection = (c, p) => original({ ...c, requests: c.requests.map((r) => ({ ...r, folderId: 'missing-folder' })) }, p);
    await expect(importer.run(importId)).rejects.toThrow();
    expect(await ws.getTree()).toEqual([]);
  });

  it('exports what was imported from the database, and the export imports back identically', async () => {
    const exporter = new ExportService({ workspace: ws, environments: env, settings, exportedUsing: 'Localman/test' });
    const first = await importer.analyze({ path: join(fixtures, 'nested-folders.json') });
    const { collectionIds } = await importer.run(first.importId);
    const out = await exporter.collection(collectionIds[0]!, false);
    expect(out.fileName).toBe('Nested.postman_collection.json');

    const again = await importer.analyze({ text: String(out.contents) });
    expect(again.analysis).toMatchObject({ folders: 4, requests: 5 });
    const { collectionIds: [copy] } = await importer.run(again.importId);
    const names = (id: string) =>
      ws.collectionBundle(id).then((b) => [b.folders.map((f) => f.name).sort(), b.requests.map((r) => `${r.method} ${r.url}`).sort()]);
    expect(await names(copy!)).toEqual(await names(collectionIds[0]!));

    // Soft-deleted content is not exported.
    const tree = await ws.getTree();
    const deep = tree.find((n) => n.kind === 'folder' && n.name === 'Deep' && n.collectionId === collectionIds[0])!;
    await ws.delete({ kind: 'folder', id: deep.id });
    const after = JSON.parse(String((await exporter.collection(collectionIds[0]!, false)).contents));
    expect(JSON.stringify(after)).not.toContain('Revoke');
  });

  it('backs up everything and restores by merge or replace', async () => {
    const exporter = new ExportService({ workspace: ws, environments: env, settings, exportedUsing: 'Localman/test' });
    const nested = await importer.analyze({ path: join(fixtures, 'nested-folders.json') });
    await importer.run(nested.importId);
    const vars = await importer.analyze({ path: join(fixtures, 'variables.json') });
    await importer.run(vars.importId);
    const dev = await env.create('Dev', [{ id: '1', key: 'token', value: 'tok-123', enabled: true, isSecret: true }]);
    await env.setActive(dev);
    await env.saveGlobals([{ id: 'g', key: 'api_version', value: 'v1', enabled: true, isSecret: false }]);
    await settings.update({ theme: 'light', historyLimit: 1000 });

    const withSecrets = await exporter.backup(true);
    expect(withSecrets.fileName).toBe('localman-backup.json');
    expect(String(withSecrets.contents)).toContain('tok-123');
    const plain = JSON.parse(String((await exporter.backup(false)).contents));
    expect(plain).toMatchObject({ format: 'localman-backup', version: 1, includesSecrets: false, settings: { theme: 'light' } });
    expect(JSON.stringify(plain)).not.toContain('tok-123');
    expect(JSON.stringify(plain)).not.toContain('s3cr3t');

    // Merge: everything is added next to the existing data with fresh ids.
    const merge = await importer.analyze({ text: String(withSecrets.contents) });
    expect(merge.analysis).toMatchObject({ format: 'Localman Backup', collections: 2, folders: 4, requests: 6, environments: 1, warnings: [] });
    await importer.run(merge.importId, 'merge');
    expect((await ws.getTree()).filter((n) => n.kind === 'request')).toHaveLength(12);
    expect((await env.list()).map((e) => e.name)).toEqual(['Dev', 'Dev']);
    expect((await env.globals()).map((g) => g.key)).toEqual(['api_version']);

    // Replace: the workspace becomes exactly the backup, settings included.
    await settings.update({ theme: 'dark' });
    const replace = await importer.analyze({ text: String(withSecrets.contents) });
    await importer.run(replace.importId, 'replace');
    const tree = await ws.getTree();
    expect(tree.filter((n) => n.kind === 'collection').map((n) => n.name)).toEqual(['Nested', 'Variables API']);
    expect(tree.filter((n) => n.kind === 'request')).toHaveLength(6);
    const envs = await env.list();
    expect(envs.map((e) => [e.name, e.isActive, e.variables[0]?.value])).toEqual([['Dev', true, 'tok-123']]);
    expect((await settings.get()).theme).toBe('light');
    const restoredVars = await env.collectionVariables(tree.find((n) => n.name === 'Variables API')!.id);
    expect(restoredVars.find((v) => v.key === 'secret_key')).toMatchObject({ value: 's3cr3t', isSecret: true });

    // A backup without secrets warns that they will be empty.
    const noSecrets = await importer.analyze({ text: JSON.stringify(plain) });
    expect(noSecrets.analysis.warnings).toEqual(['Secret values were not included in this backup; they will be empty.']);
  });
});
