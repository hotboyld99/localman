import { useCallback, useEffect, useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { Id } from '@shared/types/domain';
import { ContextMenu, type MenuItem } from '../../components/ContextMenu';
import { VirtualList } from '../../components/VirtualList';
import { useTabs } from '../../stores/tabs-store';
import { useWorkspace } from '../../stores/workspace-store';
import { nodeMenu } from './node-menu';
import { computeMove, dropPosition, flattenVisible, type DropPosition } from './tree';
import { TreeRow } from './TreeRow';

const ROW_HEIGHT = 26;
const DRAG_MIME = 'application/x-localman-node';

export function CollectionTree() {
  const { nodes, children, expanded, selectedId, renamingId, loaded } = useWorkspace();
  const ws = useWorkspace.getState();
  const rows = useMemo(() => flattenVisible(children, expanded), [children, expanded]);
  const selectedIndex = rows.findIndex((r) => r.node.id === selectedId);

  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [drag, setDrag] = useState<Id | null>(null);
  const [drop, setDrop] = useState<{ id: Id; position: DropPosition } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    void useWorkspace.getState().load();
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    const row = rows[selectedIndex];
    const go = (i: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (next) ws.select(next.node.id);
    };
    if (e.key === 'ArrowDown') go(selectedIndex + 1);
    else if (e.key === 'ArrowUp') go(selectedIndex < 0 ? 0 : selectedIndex - 1);
    else if (!row) return;
    else if (e.key === 'ArrowRight' && row.node.kind !== 'request') ws.setExpanded(row.node.id, true);
    else if (e.key === 'ArrowLeft') {
      if (row.node.kind !== 'request' && expanded.has(row.node.id)) ws.setExpanded(row.node.id, false);
      else go(rows.findLastIndex((r, i) => i < selectedIndex && r.depth < row.depth));
    } else if (e.key === 'Enter') {
      if (row.node.kind === 'request') void useTabs.getState().openRequest(row.node.id);
      else ws.toggle(row.node.id);
    }
    else if (e.key === 'F2') ws.startRename(row.node.id);
    else if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) void ws.remove(row.node);
    else return;
    e.preventDefault();
  };

  const dropInfo = (e: DragEvent, targetId: Id) => {
    const dragged = drag ? nodes.get(drag) : undefined;
    const target = nodes.get(targetId);
    if (!dragged || !target) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const position = dropPosition(target, (e.clientY - rect.top) / rect.height);
    const move = computeMove(dragged, target, position, nodes, children);
    return move && { position, move };
  };

  if (loaded && rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 p-6 text-center text-xs text-muted">
        <p>No collections yet.</p>
        <button className="text-accent hover:underline" onClick={() => void ws.createCollection()}>
          Create a collection
        </button>
      </div>
    );
  }

  return (
    <>
      <div
        role="tree"
        aria-label="Collections"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 outline-none focus-visible:ring-1 focus-visible:ring-accent/50"
      >
        <VirtualList
          className="h-full"
          items={rows}
          rowHeight={ROW_HEIGHT}
          scrollToIndex={selectedIndex}
          renderRow={(row) => {
            const { node } = row;
            return (
              <TreeRow
                row={row}
                selected={node.id === selectedId}
                expanded={expanded.has(node.id)}
                renaming={node.id === renamingId}
                dropHint={drop?.id === node.id ? drop.position : null}
                onClick={() => {
                  ws.select(node.id);
                  if (node.kind === 'request') void useTabs.getState().openRequest(node.id);
                }}
                onToggle={() => ws.toggle(node.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  ws.select(node.id);
                  setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(node) });
                }}
                onRename={(name) =>
                  name === null ? ws.startRename(null) : void ws.rename({ kind: node.kind, id: node.id }, name)
                }
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_MIME, node.id);
                  e.dataTransfer.effectAllowed = 'move';
                  setDrag(node.id);
                }}
                onDragOver={(e) => {
                  const info = dropInfo(e, node.id);
                  if (!info) return setDrop(null);
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (drop?.id !== node.id || drop.position !== info.position) setDrop({ id: node.id, position: info.position });
                }}
                onDragLeave={() => setDrop((d) => (d?.id === node.id ? null : d))}
                onDrop={(e) => {
                  e.preventDefault();
                  const info = dropInfo(e, node.id);
                  setDrag(null);
                  setDrop(null);
                  if (info) void ws.move(info.move.ref, info.move.target);
                }}
              />
            );
          }}
        />
      </div>
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
    </>
  );
}
