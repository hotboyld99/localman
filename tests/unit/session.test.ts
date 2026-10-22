import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sameRequestContent } from '@shared/utils/request-equality';
import { openDatabase, type Database } from '../../src/main/database/connection';
import { SessionService } from '../../src/main/services/session-service';
import { WorkspaceService } from '../../src/main/services/workspace-service';
import { newRequest } from '@shared/utils/new-request';

let database: Database;
let ws: WorkspaceService;
let session: SessionService;

beforeEach(() => {
  database = openDatabase(':memory:');
  ws = new WorkspaceService(database);
  session = new SessionService(database);
});
afterEach(() => database.close());

describe('SessionService', () => {
  it('restores tabs in order with saved requests and drafts', async () => {
    const c = await ws.createCollection('C');
    const saved = await ws.createRequest({ collectionId: c, folderId: null, request: { name: 'A' } });
    const unsaved = newRequest({ name: 'Draft', url: 'https://x.dev' });
    await session.saveTabs([
      { id: 't1', requestId: saved.id, draft: null, isActive: false },
      { id: 't2', requestId: null, draft: unsaved, isActive: true },
    ]);
    const tabs = await session.loadTabs();
    expect(tabs.map((t) => [t.id, t.saved?.name ?? null, t.draft?.name ?? null, t.isActive])).toEqual([
      ['t1', 'A', null, false],
      ['t2', null, 'Draft', true],
    ]);
  });

  it('drops tabs of deleted requests unless they carry a draft', async () => {
    const c = await ws.createCollection('C');
    const a = await ws.createRequest({ collectionId: c, folderId: null, request: { name: 'A' } });
    const b = await ws.createRequest({ collectionId: c, folderId: null, request: { name: 'B' } });
    await session.saveTabs([
      { id: 't1', requestId: a.id, draft: null, isActive: true },
      { id: 't2', requestId: b.id, draft: { ...b, url: 'edited' }, isActive: false },
    ]);
    await ws.delete({ kind: 'collection', id: c });
    await ws.purgeDeleted();
    const tabs = await session.loadTabs();
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toMatchObject({ id: 't2', requestId: null, saved: null, isActive: true });
    expect(tabs[0]?.draft).toMatchObject({ url: 'edited', collectionId: null });
  });

  it('stores settings as JSON', async () => {
    expect(await session.getSetting('ui.layout')).toBeNull();
    const layout = { sidebarWidth: 300, sidebarSection: 'history', expandedIds: ['x'], selectedId: null, requestPaneRatio: 0.5 };
    await session.setSetting('ui.layout', layout);
    await session.setSetting('ui.layout', { ...layout, sidebarWidth: 320 });
    expect(await session.getSetting('ui.layout')).toEqual({ ...layout, sidebarWidth: 320 });
  });
});

describe('sameRequestContent', () => {
  it('ignores ids, placement and missing descriptions', () => {
    const a = newRequest({ headers: [{ id: '1', key: 'A', value: 'b', enabled: true }] });
    const b = { ...a, id: 'other', collectionId: 'c', sortOrder: 9, headers: [{ id: '2', key: 'A', value: 'b', description: '', enabled: true }] };
    expect(sameRequestContent(a, b)).toBe(true);
    expect(sameRequestContent(a, { ...a, url: 'x' })).toBe(false);
  });
});
