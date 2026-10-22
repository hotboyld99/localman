import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/types/domain';
import { openDatabase, type Database } from '../../src/main/database/connection';
import { WorkspaceService } from '../../src/main/services/workspace-service';

let database: Database;
let ws: WorkspaceService;

beforeEach(() => {
  database = openDatabase(':memory:');
  ws = new WorkspaceService(database);
});
afterEach(() => database.close());

/** Children of a parent as "kind:name" in display order. */
async function children(collectionId: string, folderId: string | null): Promise<string[]> {
  const tree = await ws.getTree();
  return tree
    .filter((n): n is Exclude<TreeNode, { kind: 'collection' }> =>
      n.kind === 'folder'
        ? n.collectionId === collectionId && n.parentId === folderId
        : n.kind === 'request' && n.collectionId === collectionId && n.folderId === folderId,
    )
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((n) => `${n.kind}:${n.name}`);
}

async function seed() {
  const c = await ws.createCollection('User API');
  const f = await ws.createFolder({ collectionId: c, parentFolderId: null, name: 'Auth' });
  const sub = await ws.createFolder({ collectionId: c, parentFolderId: f, name: 'Nested' });
  const login = await ws.createRequest({
    collectionId: c,
    folderId: f,
    request: {
      name: 'Login',
      method: 'POST',
      url: '{{base_url}}/login',
      headers: [{ id: 'h', key: 'Content-Type', value: 'application/json', enabled: true }],
      params: [{ id: 'p', key: 'v', value: '1', enabled: false }],
      body: { type: 'raw', language: 'json', content: '{"a":1}' },
    },
  });
  const deep = await ws.createRequest({ collectionId: c, folderId: sub, request: { name: 'Deep' } });
  const root = await ws.createRequest({ collectionId: c, folderId: null, request: { name: 'Health' } });
  return { c, f, sub, login, deep, root };
}

describe('WorkspaceService', () => {
  it('creates a nested tree and round-trips full requests', async () => {
    const { c, f, login } = await seed();
    expect(await children(c, null)).toEqual(['folder:Auth', 'request:Health']);
    expect(await children(c, f)).toEqual(['folder:Nested', 'request:Login']);

    const loaded = await ws.getRequest(login.id);
    expect(loaded).toMatchObject({
      method: 'POST',
      url: '{{base_url}}/login',
      body: { type: 'raw', language: 'json', content: '{"a":1}' },
      auth: { type: 'inherit' },
    });
    expect(loaded.headers.map((h) => [h.key, h.value, h.enabled])).toEqual([['Content-Type', 'application/json', true]]);
    expect(loaded.params.map((p) => [p.key, p.enabled])).toEqual([['v', false]]);
  });

  it('saves edits but keeps tree placement', async () => {
    const { c, f, login } = await seed();
    const saved = await ws.saveRequest({
      ...login,
      name: 'Sign in',
      method: 'PUT',
      collectionId: 'other',
      folderId: null,
      headers: [],
    });
    expect(saved).toMatchObject({ collectionId: c, folderId: f, name: 'Sign in', method: 'PUT', headers: [] });
    expect((await ws.getRequest(login.id)).headers).toEqual([]);
  });

  it('rejects invalid input', async () => {
    const { c, login } = await seed();
    await expect(ws.createCollection('  ')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(ws.saveRequest({ ...login, method: 'FETCH' as 'GET' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(ws.createFolder({ collectionId: c, parentFolderId: 'nope', name: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('renames every node kind', async () => {
    const { c, f, root } = await seed();
    await ws.rename({ kind: 'collection', id: c }, 'Users');
    await ws.rename({ kind: 'folder', id: f }, 'Authentication');
    await ws.rename({ kind: 'request', id: root.id }, 'Ping');
    const names = (await ws.getTree()).map((n) => n.name);
    expect(names).toEqual(expect.arrayContaining(['Users', 'Authentication', 'Ping']));
  });

  it('duplicates a request right after the original', async () => {
    const { c, f, login } = await seed();
    const id = await ws.duplicate({ kind: 'request', id: login.id });
    expect(await children(c, f)).toEqual(['folder:Nested', 'request:Login', 'request:Login Copy']);
    expect((await ws.getRequest(id)).headers[0]?.key).toBe('Content-Type');
  });

  it('deep-copies folders and collections', async () => {
    const { c, f } = await seed();
    const copy = await ws.duplicate({ kind: 'folder', id: f });
    expect(await children(c, null)).toEqual(['folder:Auth', 'folder:Auth Copy', 'request:Health']);
    expect(await children(c, copy)).toEqual(['folder:Nested', 'request:Login']);

    const c2 = await ws.duplicate({ kind: 'collection', id: c });
    expect(await children(c2, null)).toEqual(['folder:Auth', 'folder:Auth Copy', 'request:Health']);
    const tree = await ws.getTree();
    expect(tree.filter((n) => n.kind === 'request')).toHaveLength(3 + 2 + 5);
    expect(tree.filter((n) => n.kind === 'collection').map((n) => n.name)).toEqual(['User API', 'User API Copy']);
  });

  it('soft-deletes a subtree and restores exactly what was deleted together', async () => {
    const { c, f, deep, login } = await seed();
    await ws.delete({ kind: 'request', id: deep.id }); // deleted earlier, separately
    await ws.delete({ kind: 'folder', id: f });
    expect(await children(c, null)).toEqual(['request:Health']);
    await expect(ws.getRequest(login.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await ws.restore({ kind: 'folder', id: f });
    expect(await children(c, f)).toEqual(['folder:Nested', 'request:Login']);
    expect((await ws.getTree()).some((n) => n.id === deep.id)).toBe(false);

    await ws.restore({ kind: 'request', id: deep.id });
    expect((await ws.getTree()).some((n) => n.id === deep.id)).toBe(true);
  });

  it('purges soft-deleted rows permanently', async () => {
    const { c } = await seed();
    await ws.delete({ kind: 'collection', id: c });
    expect(await ws.getTree()).toEqual([]);
    await ws.purgeDeleted();
    await expect(ws.restore({ kind: 'collection', id: c })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(database.raw.prepare('SELECT count(*) AS n FROM request_headers').get()).toEqual({ n: 0 });
  });

  it('moves and reorders requests and folders', async () => {
    const { c, f, sub, root, login } = await seed();
    await ws.move({ kind: 'request', id: root.id }, { collectionId: c, folderId: f, index: 0 });
    expect(await children(c, f)).toEqual(['request:Health', 'folder:Nested', 'request:Login']);

    await ws.move({ kind: 'request', id: login.id }, { collectionId: c, folderId: f, index: 0 });
    expect(await children(c, f)).toEqual(['request:Login', 'request:Health', 'folder:Nested']);

    await ws.move({ kind: 'folder', id: sub }, { collectionId: c, folderId: null, index: 99 });
    expect(await children(c, null)).toEqual(['folder:Auth', 'folder:Nested']);
  });

  it('moves a folder subtree across collections and blocks cycles', async () => {
    const { c, f, sub, deep } = await seed();
    await expect(ws.move({ kind: 'folder', id: f }, { collectionId: c, folderId: sub, index: 0 })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    const c2 = await ws.createCollection('Other');
    await ws.move({ kind: 'folder', id: f }, { collectionId: c2, folderId: null, index: 0 });
    expect(await children(c2, null)).toEqual(['folder:Auth']);
    expect((await ws.getRequest(deep.id)).collectionId).toBe(c2);
  });

  it('reorders collections', async () => {
    await ws.createCollection('A');
    await ws.createCollection('B');
    const c = await ws.createCollection('C');
    await ws.move({ kind: 'collection', id: c }, { collectionId: c, folderId: null, index: 0 });
    const names = (await ws.getTree()).filter((n) => n.kind === 'collection').map((n) => n.name);
    expect(names).toEqual(['C', 'A', 'B']);
  });

  it('stores container auth and builds the inheritance chain', async () => {
    const { c, f, sub } = await seed();
    expect(ws.getContainerAuth({ kind: 'collection', id: c })).toEqual({ type: 'none' });
    ws.setContainerAuth({ kind: 'collection', id: c }, { type: 'bearer', token: 't' });
    ws.setContainerAuth({ kind: 'folder', id: f }, { type: 'basic', username: 'u', password: 'p' });
    expect(await ws.authChain(c, sub)).toEqual([
      { type: 'inherit' },
      { type: 'basic', username: 'u', password: 'p' },
      { type: 'bearer', token: 't' },
    ]);
    ws.setContainerAuth({ kind: 'collection', id: c }, { type: 'inherit' });
    expect(ws.getContainerAuth({ kind: 'collection', id: c })).toEqual({ type: 'none' });
    expect(() => ws.setContainerAuth({ kind: 'folder', id: f }, { type: 'oauth' } as never)).toThrow();
  });
});
