import { describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/types/domain';
import { buildPaths, highlight, searchNodes } from '@renderer/features/search/search';

const list: TreeNode[] = [
  { kind: 'collection', id: 'c1', name: 'User API', sortOrder: 0 },
  { kind: 'folder', id: 'f1', collectionId: 'c1', parentId: null, name: 'Authentication', sortOrder: 0 },
  { kind: 'request', id: 'r1', collectionId: 'c1', folderId: 'f1', name: 'Login', method: 'POST', url: '{{base_url}}/auth/login', sortOrder: 0 },
  { kind: 'request', id: 'r2', collectionId: 'c1', folderId: 'f1', name: 'Logout', method: 'POST', url: '{{base_url}}/auth/logout', sortOrder: 1 },
  { kind: 'request', id: 'r3', collectionId: 'c1', folderId: null, name: 'Get user profile', method: 'GET', url: '{{base_url}}/me', sortOrder: 1 },
  { kind: 'collection', id: 'c2', name: 'Billing', sortOrder: 1 },
  { kind: 'request', id: 'r4', collectionId: 'c2', folderId: null, name: 'Invoices', method: 'GET', url: 'https://billing.dev/invoices?login=1', sortOrder: 0 },
];
const nodes = new Map(list.map((n) => [n.id, n]));
const paths = buildPaths(nodes);
const ids = (q: string, kinds?: TreeNode['kind'][]) => searchNodes(nodes, paths, q, { kinds }).map((r) => r.node.id);

describe('search', () => {
  it('builds breadcrumb paths', () => {
    expect(paths.get('r1')).toEqual(['User API', 'Authentication']);
    expect(paths.get('c1')).toEqual([]);
  });

  it('ranks name matches above URL matches', () => {
    expect(ids('login')).toEqual(['r1', 'r4']);
    expect(searchNodes(nodes, paths, 'login')[0]?.path).toEqual(['User API', 'Authentication']);
  });

  it('requires every token, matching name, path or URL', () => {
    expect(ids('auth log')).toEqual(['r1', 'r2']);
    expect(ids('billing invoices')).toEqual(['r4']);
    expect(ids('/me')).toEqual(['r3']);
  });

  it('matches word starts and subsequences', () => {
    expect(ids('profile')).toEqual(['r3']);
    expect(ids('gtusr')).toEqual(['r3']);
  });

  it('filters by kind and lists everything for an empty query', () => {
    expect(ids('bill', ['collection'])).toEqual(['c2']);
    expect(ids('', ['request'])).toHaveLength(4);
  });

  it('highlights query tokens', () => {
    expect(highlight('Get user profile', 'user')).toEqual([
      { text: 'Get ', hit: false },
      { text: 'user', hit: true },
      { text: ' profile', hit: false },
    ]);
  });

  it('searches 10,000 requests fast', () => {
    const big = new Map<string, TreeNode>([['c', { kind: 'collection', id: 'c', name: 'Big', sortOrder: 0 }]]);
    for (let i = 0; i < 10_000; i++) {
      big.set(`r${i}`, { kind: 'request', id: `r${i}`, collectionId: 'c', folderId: null, name: `Request ${i}`, method: 'GET', url: `https://x/items/${i}`, sortOrder: i });
    }
    const p = buildPaths(big);
    const t = performance.now();
    const res = searchNodes(big, p, 'items 9999');
    expect(performance.now() - t).toBeLessThan(50);
    expect(res[0]?.node.id).toBe('r9999');
  });
});
