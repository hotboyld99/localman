import type { MoveTarget, NodeRef } from '@shared/ipc/contract';
import type { Id, TreeNode } from '@shared/types/domain';

/** Children of each container, sorted. Key: collection id or folder id. Root key '' holds collections. */
export type ChildrenMap = Map<Id, TreeNode[]>;

export function parentKey(n: TreeNode): Id {
  if (n.kind === 'collection') return '';
  if (n.kind === 'folder') return n.parentId ?? n.collectionId;
  return n.folderId ?? n.collectionId;
}

export function buildChildren(nodes: TreeNode[]): ChildrenMap {
  const map: ChildrenMap = new Map();
  for (const n of nodes) {
    const key = parentKey(n);
    const list = map.get(key);
    if (list) list.push(n);
    else map.set(key, [n]);
  }
  for (const list of map.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
  return map;
}

export interface VisibleRow {
  node: TreeNode;
  depth: number;
  hasChildren: boolean;
}

/** Depth-first list of rows whose ancestors are all expanded. Iterative to survive deep trees. */
export function flattenVisible(children: ChildrenMap, expanded: ReadonlySet<Id>): VisibleRow[] {
  const rows: VisibleRow[] = [];
  const stack: { node: TreeNode; depth: number }[] = [...(children.get('') ?? [])]
    .reverse()
    .map((node) => ({ node, depth: 0 }));
  while (stack.length) {
    const { node, depth } = stack.pop() as { node: TreeNode; depth: number };
    const kids = node.kind === 'request' ? undefined : children.get(node.id);
    rows.push({ node, depth, hasChildren: !!kids?.length });
    if (kids && expanded.has(node.id)) {
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i] as TreeNode, depth: depth + 1 });
    }
  }
  return rows;
}

/** Ids of the node's ancestors, nearest first (folders, then the collection). */
export function ancestors(nodes: Map<Id, TreeNode>, id: Id): Id[] {
  const out: Id[] = [];
  let n = nodes.get(id);
  while (n && n.kind !== 'collection') {
    const key = parentKey(n);
    out.push(key);
    n = nodes.get(key);
  }
  return out;
}

export type DropPosition = 'before' | 'after' | 'inside';

/** Where a drop lands, from the pointer's vertical position inside the target row (0..1). */
export function dropPosition(target: TreeNode, ratio: number): DropPosition {
  if (target.kind === 'request') return ratio < 0.5 ? 'before' : 'after';
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
}

/**
 * Translates a drag of `dragged` onto `target` into a move. Returns null for drops that make no sense
 * (onto itself, a folder into its own subtree, a collection inside anything).
 */
export function computeMove(
  dragged: TreeNode,
  target: TreeNode,
  position: DropPosition,
  nodes: Map<Id, TreeNode>,
  children: ChildrenMap,
): { ref: NodeRef; target: MoveTarget } | null {
  if (dragged.id === target.id) return null;
  const ref = { kind: dragged.kind, id: dragged.id };

  if (dragged.kind === 'collection') {
    if (target.kind !== 'collection' || position === 'inside') return null;
    const order = (children.get('') ?? []).filter((c) => c.id !== dragged.id);
    const at = order.findIndex((c) => c.id === target.id) + (position === 'after' ? 1 : 0);
    return { ref, target: { collectionId: dragged.id, folderId: null, index: at } };
  }

  if (dragged.kind === 'folder' && (target.id === dragged.id || ancestors(nodes, target.id).includes(dragged.id))) {
    return null;
  }

  // Folders and requests can only live inside a collection, so any drop on a collection row appends to its root.
  if (target.kind === 'collection' || position === 'inside') {
    if (target.kind === 'request') return null;
    const index = (children.get(target.id) ?? []).filter((c) => c.id !== dragged.id).length;
    const collectionId = target.kind === 'collection' ? target.id : target.collectionId;
    const folderId = target.kind === 'folder' ? target.id : null;
    return { ref, target: { collectionId, folderId, index } };
  }

  const key = parentKey(target);
  const siblings = (children.get(key) ?? []).filter((c) => c.id !== dragged.id);
  const at = siblings.findIndex((c) => c.id === target.id) + (position === 'after' ? 1 : 0);
  const folderId = target.kind === 'folder' ? target.parentId : target.folderId;
  return { ref, target: { collectionId: target.collectionId, folderId, index: at } };
}
