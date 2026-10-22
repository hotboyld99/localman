import { describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/types/domain';
import { buildChildren, computeMove, dropPosition, flattenVisible } from '@renderer/features/collections/tree';

const nodes: TreeNode[] = [
  { kind: 'collection', id: 'c2', name: 'C2', sortOrder: 1 },
  { kind: 'collection', id: 'c1', name: 'C1', sortOrder: 0 },
  { kind: 'folder', id: 'f1', collectionId: 'c1', parentId: null, name: 'F1', sortOrder: 0 },
  { kind: 'folder', id: 'f2', collectionId: 'c1', parentId: 'f1', name: 'F2', sortOrder: 1 },
  { kind: 'request', id: 'r1', collectionId: 'c1', folderId: 'f1', name: 'R1', method: 'GET', url: '', sortOrder: 0 },
  { kind: 'request', id: 'r2', collectionId: 'c1', folderId: null, name: 'R2', method: 'POST', url: '', sortOrder: 1 },
  { kind: 'request', id: 'r3', collectionId: 'c1', folderId: 'f2', name: 'R3', method: 'GET', url: '', sortOrder: 0 },
];
const byId = new Map(nodes.map((n) => [n.id, n]));
const children = buildChildren(nodes);
const node = (id: string) => byId.get(id) as TreeNode;

describe('flattenVisible', () => {
  it('shows only collections when nothing is expanded', () => {
    expect(flattenVisible(children, new Set()).map((r) => r.node.id)).toEqual(['c1', 'c2']);
  });

  it('walks expanded containers depth-first in sort order with depth', () => {
    const rows = flattenVisible(children, new Set(['c1', 'f1', 'f2']));
    expect(rows.map((r) => `${r.node.id}@${r.depth}`)).toEqual(['c1@0', 'f1@1', 'r1@2', 'f2@2', 'r3@3', 'r2@1', 'c2@0']);
    expect(rows.find((r) => r.node.id === 'c2')?.hasChildren).toBe(false);
  });
});

describe('dropPosition', () => {
  it('splits requests in halves and containers in thirds', () => {
    expect(dropPosition(node('r1'), 0.4)).toBe('before');
    expect(dropPosition(node('r1'), 0.6)).toBe('after');
    expect(dropPosition(node('f1'), 0.5)).toBe('inside');
    expect(dropPosition(node('f1'), 0.9)).toBe('after');
  });
});

describe('computeMove', () => {
  const move = (d: string, t: string, p: 'before' | 'after' | 'inside') =>
    computeMove(node(d), node(t), p, byId, children);

  it('reorders a request before a sibling', () => {
    expect(move('r2', 'f1', 'before')?.target).toEqual({ collectionId: 'c1', folderId: null, index: 0 });
  });

  it('moves a request into a folder at the end', () => {
    expect(move('r2', 'f1', 'inside')?.target).toEqual({ collectionId: 'c1', folderId: 'f1', index: 2 });
  });

  it('moves a request after a request in another folder', () => {
    expect(move('r2', 'r3', 'after')?.target).toEqual({ collectionId: 'c1', folderId: 'f2', index: 1 });
  });

  it('drops onto a collection row append to its root', () => {
    expect(move('r1', 'c2', 'before')?.target).toEqual({ collectionId: 'c2', folderId: null, index: 0 });
  });

  it('reorders collections only relative to collections', () => {
    expect(move('c2', 'c1', 'before')?.target.index).toBe(0);
    expect(move('c2', 'f1', 'before')).toBeNull();
    expect(move('c1', 'c2', 'inside')).toBeNull();
  });

  it('rejects dropping a folder into itself or its descendants', () => {
    expect(move('f1', 'f2', 'inside')).toBeNull();
    expect(move('f1', 'r3', 'after')).toBeNull();
    expect(move('f1', 'f1', 'inside')).toBeNull();
  });
});
