import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import type { TreeNode } from '@shared/types/domain';
import { MethodBadge } from '../../components/MethodBadge';
import { useTabs } from '../../stores/tabs-store';
import { useUi } from '../../stores/ui-store';
import { useWorkspace } from '../../stores/workspace-store';
import { buildPaths, highlight, searchNodes, type SearchResult } from './search';

type Mode = 'global' | 'quick';

export const useSearch = create<{ mode: Mode | null; open(mode: Mode): void; close(): void }>((set) => ({
  mode: null,
  open: (mode) => set({ mode }),
  close: () => set({ mode: null }),
}));

const KIND_LABEL: Record<TreeNode['kind'], string> = { collection: 'Collection', folder: 'Folder', request: 'Request' };

/** ⌘K: everything (collections, folders, requests, URLs). ⌘P: requests only. */
export function SearchPalette() {
  const mode = useSearch((s) => s.mode);
  return mode ? <Palette key={mode} mode={mode} /> : null;
}

function Palette({ mode }: { mode: Mode }) {
  const close = useSearch((s) => s.close);
  const nodes = useWorkspace((s) => s.nodes);
  const openTabIds = useTabs((s) => s.tabs.map((t) => t.saved?.id).filter(Boolean).join(','));
  const paths = useMemo(() => buildPaths(nodes), [nodes]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    const found = searchNodes(nodes, paths, query, { kinds: mode === 'quick' ? ['request'] : undefined });
    if (query.trim() || mode !== 'quick') return found;
    // Quick open with no query: requests already open in tabs first.
    const open = new Set(openTabIds.split(','));
    return [...found].sort((a, b) => Number(open.has(b.node.id)) - Number(open.has(a.node.id)) || a.node.name.localeCompare(b.node.name));
  }, [nodes, paths, query, mode, openTabIds]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (r: SearchResult | undefined) => {
    if (!r) return;
    close();
    useUi.getState().set({ sidebarSection: 'collections' });
    const ws = useWorkspace.getState();
    ws.reveal(r.node.id);
    if (r.node.kind === 'request') void useTabs.getState().openRequest(r.node.id);
    else ws.setExpanded(r.node.id, true);
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-center bg-black/40 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-label={mode === 'quick' ? 'Quick Open' : 'Search'}
        className="flex max-h-[60vh] w-[640px] flex-col overflow-hidden rounded-lg border border-border bg-panel shadow-2xl"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="search-results"
          aria-label={mode === 'quick' ? 'Open request by name' : 'Search collections, folders, requests and URLs'}
          placeholder={mode === 'quick' ? 'Open request by name…' : 'Search collections, folders, requests, URLs…'}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setActive((i) => Math.min(i + 1, results.length - 1));
            else if (e.key === 'ArrowUp') setActive((i) => Math.max(i - 1, 0));
            else if (e.key === 'Enter') choose(results[active]);
            else if (e.key === 'Escape') close();
            else return;
            e.preventDefault();
          }}
          className="border-b border-border bg-transparent px-4 py-3 text-sm outline-none select-text"
        />
        <ul id="search-results" ref={listRef} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-auto py-1">
          {results.length === 0 && <li className="px-4 py-3 text-xs text-muted">No matches.</li>}
          {results.map((r, i) => (
            <li
              key={r.node.id}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(r)}
              className={`flex cursor-default flex-col px-4 py-1.5 ${i === active ? 'bg-accent/20' : ''}`}
            >
              <span className="flex items-center gap-2 text-sm">
                {r.node.kind === 'request' ? <MethodBadge method={r.node.method} /> : <span className="w-8 shrink-0 text-[10px] text-muted">{KIND_LABEL[r.node.kind]}</span>}
                <span className="truncate">
                  {highlight(r.node.name, query).map((p, j) =>
                    p.hit ? (
                      <mark key={j} className="rounded-sm bg-accent/30 text-text">
                        {p.text}
                      </mark>
                    ) : (
                      <span key={j}>{p.text}</span>
                    ),
                  )}
                </span>
              </span>
              {(r.path.length > 0 || r.node.kind === 'request') && (
                <span className="truncate pl-10 text-[11px] text-muted">
                  {r.path.join(' › ')}
                  {r.node.kind === 'request' && r.node.url && <span className="font-mono"> · {r.node.url}</span>}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex gap-4 border-t border-border px-4 py-1.5 text-[10px] text-muted">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
