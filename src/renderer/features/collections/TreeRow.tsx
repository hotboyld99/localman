import { useEffect, useRef, type DragEvent, type MouseEvent } from 'react';
import { MethodBadge } from '../../components/MethodBadge';
import type { DropPosition, VisibleRow } from './tree';

interface Props {
  row: VisibleRow;
  selected: boolean;
  expanded: boolean;
  renaming: boolean;
  dropHint: DropPosition | null;
  onClick(): void;
  onToggle(): void;
  onContextMenu(e: MouseEvent): void;
  onRename(name: string | null): void;
  onDragStart(e: DragEvent): void;
  onDragOver(e: DragEvent): void;
  onDrop(e: DragEvent): void;
  onDragLeave(): void;
}

const DROP_CLASS: Record<DropPosition, string> = {
  before: 'shadow-[inset_0_2px_0_var(--accent)]',
  after: 'shadow-[inset_0_-2px_0_var(--accent)]',
  inside: 'bg-accent/25',
};

export function TreeRow(props: Props) {
  const { row, selected, expanded, renaming, dropHint } = props;
  const { node, depth } = row;
  const isContainer = node.kind !== 'request';

  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={isContainer ? expanded : undefined}
      aria-level={depth + 1}
      draggable={!renaming}
      onClick={props.onClick}
      onDoubleClick={isContainer ? props.onToggle : undefined}
      onContextMenu={props.onContextMenu}
      onDragStart={props.onDragStart}
      onDragOver={props.onDragOver}
      onDrop={props.onDrop}
      onDragLeave={props.onDragLeave}
      style={{ paddingLeft: 6 + depth * 14 }}
      className={`flex h-full cursor-default items-center gap-1 pr-2 ${
        selected ? 'bg-accent/20' : 'hover:bg-elevated'
      } ${dropHint ? DROP_CLASS[dropHint] : ''}`}
    >
      <span
        className="w-3 shrink-0 text-center text-[10px] text-muted"
        onClick={(e) => {
          if (!isContainer) return;
          e.stopPropagation();
          props.onToggle();
        }}
      >
        {isContainer && row.hasChildren ? (expanded ? '▾' : '▸') : ''}
      </span>
      {node.kind === 'request' ? (
        <MethodBadge method={node.method} />
      ) : (
        <FolderIcon open={expanded} collection={node.kind === 'collection'} />
      )}
      {renaming ? (
        <RenameInput initial={node.name} onDone={props.onRename} />
      ) : (
        <span className={`truncate ${node.kind === 'collection' ? 'font-medium' : ''}`} title={node.name}>
          {node.name}
        </span>
      )}
    </div>
  );
}

function RenameInput({ initial, onDone }: { initial: string; onDone(name: string | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      aria-label="Name"
      defaultValue={initial}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(e.currentTarget.value);
        if (e.key === 'Escape') finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
      className="min-w-0 flex-1 rounded border border-accent bg-bg px-1 outline-none"
    />
  );
}

function FolderIcon({ open, collection }: { open: boolean; collection: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" className="mr-1 shrink-0 text-muted" aria-hidden>
      {collection ? (
        <path fill="currentColor" d="M2 3h12v2H2zm1 3h10v2H3zm1 3h8v4H4z" opacity=".85" />
      ) : (
        <path
          fill="currentColor"
          d={open ? 'M1 4h5l1 1h7v2H4l-2 6H1zm3 4h11l-2 6H2z' : 'M1 3h5l1.5 1.5H15V13H1z'}
          opacity=".85"
        />
      )}
    </svg>
  );
}
