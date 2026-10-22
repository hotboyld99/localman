import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpRequest, TreeNode } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';
import { isDirty, useTabs } from '@renderer/stores/tabs-store';

const saved = (over: Partial<HttpRequest> = {}): HttpRequest =>
  newRequest({ collectionId: 'c1', folderId: null, name: 'Login', ...over });

function requestNode(r: HttpRequest, over: Partial<TreeNode> = {}): TreeNode {
  return {
    kind: 'request',
    id: r.id,
    collectionId: r.collectionId ?? '',
    folderId: r.folderId,
    name: r.name,
    method: r.method,
    url: r.url,
    sortOrder: 0,
    ...over,
  } as TreeNode;
}

beforeEach(() => {
  useTabs.setState({ tabs: [], activeId: null });
  vi.stubGlobal('window', { api: {} });
});

describe('tabs store', () => {
  it('opens an existing request once and activates it', async () => {
    const req = saved();
    const get = vi.fn().mockResolvedValue(req);
    vi.stubGlobal('window', { api: { requests: { get } } });
    await useTabs.getState().openRequest(req.id);
    await useTabs.getState().openRequest(req.id);
    expect(get).toHaveBeenCalledTimes(1);
    expect(useTabs.getState().tabs).toHaveLength(1);
    expect(isDirty(useTabs.getState().tabs[0]!)).toBe(false);
  });

  it('tracks dirtiness against the saved copy', () => {
    const req = saved();
    useTabs.setState({ tabs: [{ id: 't', saved: req, draft: req }], activeId: 't' });
    useTabs.getState().updateDraft('t', (r) => ({ ...r, url: 'https://x' }));
    expect(isDirty(useTabs.getState().tabs[0]!)).toBe(true);
    useTabs.getState().updateDraft('t', (r) => ({ ...r, url: req.url }));
    expect(isDirty(useTabs.getState().tabs[0]!)).toBe(false);
  });

  it('activates the neighbour when closing the active tab, and reorders', () => {
    const s = useTabs.getState();
    s.newTab({ name: 'A' });
    s.newTab({ name: 'B' });
    s.newTab({ name: 'C' });
    const [a, b, c] = useTabs.getState().tabs;
    useTabs.getState().move(c!.id, 0);
    expect(useTabs.getState().tabs.map((t) => t.draft.name)).toEqual(['C', 'A', 'B']);
    useTabs.getState().activate(a!.id);
    useTabs.getState().close(a!.id);
    expect(useTabs.getState().activeId).toBe(b!.id);
  });

  it('duplicates a tab as an unsaved copy next to it', () => {
    const req = saved();
    useTabs.setState({ tabs: [{ id: 't', saved: req, draft: req }], activeId: 't' });
    useTabs.getState().duplicate('t');
    const [, copy] = useTabs.getState().tabs;
    expect(copy).toMatchObject({ saved: null, draft: { name: 'Login Copy' } });
    expect(copy!.draft.id).not.toBe(req.id);
  });

  it('follows renames/moves in the tree and handles deleted requests', () => {
    const clean = saved({ name: 'Clean' });
    const edited = saved({ name: 'Edited' });
    useTabs.setState({
      tabs: [
        { id: 'clean', saved: clean, draft: clean },
        { id: 'edited', saved: edited, draft: { ...edited, url: 'changed' } },
      ],
      activeId: 'clean',
    });
    useTabs.getState().syncWithTree(new Map([[clean.id, requestNode(clean, { name: 'Renamed', folderId: 'f1' } as Partial<TreeNode>)]]));
    const [first, second] = useTabs.getState().tabs;
    expect(first?.draft).toMatchObject({ name: 'Renamed', folderId: 'f1' });
    expect(isDirty(first!)).toBe(false);
    expect(second).toMatchObject({ saved: null, draft: { url: 'changed', collectionId: null } });

    useTabs.getState().syncWithTree(new Map());
    expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(['edited']);
    expect(useTabs.getState().activeId).toBe('edited');
  });
});

describe('tabs store saving', () => {
  it('saves in place, keeping edits typed while the save was in flight', async () => {
    const req = saved({ url: 'https://a' });
    let finish: (r: HttpRequest) => void = () => undefined;
    const save = vi.fn(() => new Promise<HttpRequest>((r) => (finish = r)));
    vi.stubGlobal('window', { api: { requests: { save } } });
    useTabs.setState({ tabs: [{ id: 't', saved: req, draft: { ...req, url: 'https://b' } }], activeId: 't' });
    const pending = useTabs.getState().save('t');
    useTabs.getState().updateDraft('t', (r) => ({ ...r, url: 'https://c' }));
    finish({ ...req, url: 'https://b' });
    expect(await pending).toBe(true);
    const tab = useTabs.getState().tabs[0]!;
    expect(tab.saved?.url).toBe('https://b');
    expect(tab.draft.url).toBe('https://c');
    expect(isDirty(tab)).toBe(true);
  });

  it('does not save unsaved drafts in place; Save As creates the request', async () => {
    const created = saved({ name: 'Created' });
    const create = vi.fn().mockResolvedValue(created);
    vi.stubGlobal('window', { api: { requests: { create }, workspace: { tree: vi.fn().mockResolvedValue([]) } } });
    useTabs.getState().newTab({ name: 'Draft' });
    const id = useTabs.getState().activeId!;
    expect(await useTabs.getState().save(id)).toBe(false);
    expect(await useTabs.getState().saveAs(id, { collectionId: 'c1', folderId: null, name: 'Created' })).toBe(true);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ collectionId: 'c1', folderId: null, request: expect.objectContaining({ name: 'Created' }) }));
    expect(isDirty(useTabs.getState().tabs[0]!)).toBe(false);
  });

  it('reports a failed save and keeps the tab dirty', async () => {
    const req = saved();
    vi.stubGlobal('window', { api: { requests: { save: vi.fn().mockRejectedValue({ code: 'NOT_FOUND', message: 'Request not found' }) } } });
    useTabs.setState({ tabs: [{ id: 't', saved: req, draft: { ...req, url: 'x' } }], activeId: 't' });
    expect(await useTabs.getState().save('t')).toBe(false);
    expect(isDirty(useTabs.getState().tabs[0]!)).toBe(true);
  });
});
