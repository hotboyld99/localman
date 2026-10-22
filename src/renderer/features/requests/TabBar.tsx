import { useCallback, useState } from 'react';
import type { Id } from '@shared/types/domain';
import { ContextMenu, type MenuItem } from '../../components/ContextMenu';
import { MethodBadge } from '../../components/MethodBadge';
import { isDirty, useTabs } from '../../stores/tabs-store';
import { useCodeDialog } from '../codegen/CodeDialog';
import { copyAsCurlItems } from '../codegen/copy-as-curl';
import { closeTab } from './tab-actions';
import { shortcut } from '../../app/platform';

export function TabBar() {
  const { tabs, activeId } = useTabs();
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [dragId, setDragId] = useState<Id | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const actions = useTabs.getState();

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-panel">
      <div role="tablist" aria-label="Open requests" className="flex min-w-0 overflow-x-auto">
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          const dirty = isDirty(tab);
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              title={tab.draft.url || tab.draft.name}
              draggable
              onDragStart={() => setDragId(tab.id)}
              onDragOver={(e) => dragId && e.preventDefault()}
              onDrop={() => {
                if (dragId) actions.move(dragId, index);
                setDragId(null);
              }}
              onClick={() => actions.activate(tab.id)}
              onAuxClick={(e) => e.button === 1 && closeTab(tab.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    { label: 'Duplicate Tab', onSelect: () => actions.duplicate(tab.id) },
                    'separator',
                    // Reads the latest draft at click time.
                    ...copyAsCurlItems(async () => useTabs.getState().tabs.find((t) => t.id === tab.id)?.draft ?? tab.draft),
                    { label: 'Generate Code', onSelect: () => useCodeDialog.getState().open(tab.draft) },
                    'separator',
                    { label: 'Close', hint: shortcut('W'), onSelect: () => closeTab(tab.id) },
                    { label: 'Close Others', onSelect: () => actions.closeOthers(tab.id) },
                  ],
                });
              }}
              className={`group flex max-w-56 min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-border px-3 ${
                active ? 'bg-bg shadow-[inset_0_2px_0_var(--accent)]' : 'text-muted hover:bg-elevated'
              }`}
            >
              <MethodBadge method={tab.draft.method} />
              <span className={`truncate ${tab.saved ? '' : 'italic'}`}>{tab.draft.name}</span>
              <button
                aria-label={`Close ${tab.draft.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className="ml-1 w-4 shrink-0 rounded text-center text-muted hover:bg-elevated hover:text-text"
              >
                {/* A dirty tab shows "*" until hovered, like most editors. */}
                <span className={dirty ? 'group-hover:hidden' : 'hidden'} aria-label="Unsaved changes">
                  *
                </span>
                <span className={dirty ? 'hidden group-hover:inline' : 'invisible group-hover:visible'}>×</span>
              </button>
            </div>
          );
        })}
      </div>
      <button
        aria-label="New Request"
        title={`New Request (${shortcut('N')})`}
        onClick={() => actions.newTab()}
        className="px-3 text-base text-muted hover:bg-elevated hover:text-text"
      >
        +
      </button>
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
    </div>
  );
}
