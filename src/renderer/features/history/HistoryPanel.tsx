import { useCallback, useMemo, useState } from 'react';
import type { HistorySummary, HttpMethod } from '@shared/types/domain';
import { ContextMenu, type MenuItem } from '../../components/ContextMenu';
import { MethodBadge } from '../../components/MethodBadge';
import { Button, Modal } from '../../components/Modal';
import { VirtualList } from '../../components/VirtualList';
import { useHistory } from '../../stores/history-store';
import { statusColor } from '../response/ResponseMeta';

const FILTERS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const ROW = 28;

type Row = { kind: 'day'; label: string } | { kind: 'entry'; entry: HistorySummary };

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

export function HistoryPanel() {
  const { items, search, methods, setSearch, toggleMethod, open, remove, clear } = useHistory();
  const [confirmClear, setConfirmClear] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const rows = useMemo(() => {
    const out: Row[] = [];
    let last = '';
    for (const entry of items) {
      const label = dayLabel(entry.createdAt);
      if (label !== last) out.push({ kind: 'day', label });
      last = label;
      out.push({ kind: 'entry', entry });
    }
    return out;
  }, [items]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 border-b border-border p-2">
        <input
          type="search"
          aria-label="Search history"
          placeholder="Search URLs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded border border-border bg-bg px-2 py-1 text-xs outline-none focus:border-accent"
        />
        <div className="flex flex-wrap items-center gap-1">
          {FILTERS.map((m) => (
            <button
              key={m}
              aria-pressed={methods.includes(m)}
              onClick={() => toggleMethod(m)}
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                methods.includes(m) ? 'border-accent bg-accent/20 text-text' : 'border-border text-muted hover:text-text'
              }`}
            >
              {m}
            </button>
          ))}
          <span className="flex-1" />
          {items.length > 0 && (
            <button className="text-[11px] text-muted hover:text-red-400" onClick={() => setConfirmClear(true)}>
              Clear
            </button>
          )}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="p-4 text-xs text-muted">{search || methods.length ? 'No matching requests.' : 'Requests you send will appear here.'}</p>
      ) : (
        <VirtualList
          className="min-h-0 flex-1"
          items={rows}
          rowHeight={ROW}
          renderRow={(row) =>
            row.kind === 'day' ? (
              <div className="flex h-full items-end px-3 pb-1 text-[10px] font-semibold tracking-wide text-muted uppercase">{row.label}</div>
            ) : (
              <button
                aria-label={`${row.entry.method} ${row.entry.url}`}
                onClick={() => void open(row.entry.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      { label: 'Open in New Tab', onSelect: () => void open(row.entry.id) },
                      { label: 'Delete', danger: true, onSelect: () => void remove(row.entry.id) },
                    ],
                  });
                }}
                title={`${new Date(row.entry.createdAt).toLocaleString()} · ${row.entry.durationMs ?? '—'} ms`}
                className="flex h-full w-full items-center gap-1 px-3 text-left text-xs hover:bg-elevated"
              >
                <MethodBadge method={row.entry.method} />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{row.entry.url}</span>
                <span className={`shrink-0 font-mono text-[10px] ${row.entry.statusCode ? statusColor(row.entry.statusCode) : 'text-red-400'}`}>
                  {row.entry.statusCode ?? 'ERR'}
                </span>
              </button>
            )
          }
        />
      )}
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
      {confirmClear && (
        <Modal
          title="Clear history"
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <Button onClick={() => setConfirmClear(false)}>Cancel</Button>
              <Button
                variant="danger"
                data-autofocus
                onClick={() => {
                  setConfirmClear(false);
                  void clear();
                }}
              >
                Clear all
              </Button>
            </>
          }
        >
          <p>Delete all request history? This cannot be undone.</p>
        </Modal>
      )}
    </div>
  );
}
