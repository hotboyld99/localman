import { useCallback, useState } from 'react';
import { ContextMenu, type MenuItem } from '../../components/ContextMenu';
import { useEnvironments } from '../../stores/environment-store';
import { useExportDialog } from '../exporter/ExportDialog';
import { GLOBALS, useEnvironmentDialog } from './EnvironmentsDialog';

/** Sidebar list of environments. Click to edit; the check marks the active one. */
export function EnvironmentsPanel() {
  const { environments, setActive, create, duplicate, remove } = useEnvironments();
  const open = useEnvironmentDialog((s) => s.open);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-end px-2 py-1">
        <button
          title="New Environment"
          aria-label="New Environment"
          onClick={() => void create('New Environment').then((id) => id && open(id))}
          className="rounded px-2 text-base leading-6 text-muted hover:bg-elevated hover:text-text"
        >
          +
        </button>
      </div>
      <ul aria-label="Environments" className="min-h-0 flex-1 overflow-auto text-xs">
        <li>
          <button className="w-full px-3 py-1.5 text-left italic hover:bg-elevated" onClick={() => open(GLOBALS)}>
            Globals
          </button>
        </li>
        {environments.map((env) => (
          <li key={env.id} className="group flex items-center hover:bg-elevated">
            <button
              aria-label={`Set ${env.name} active`}
              title={env.isActive ? 'Active environment' : 'Set active'}
              onClick={() => void setActive(env.isActive ? null : env.id)}
              className={`w-7 shrink-0 py-1.5 ${env.isActive ? 'text-emerald-400' : 'text-transparent group-hover:text-muted'}`}
            >
              ✓
            </button>
            <button
              className="min-w-0 flex-1 truncate py-1.5 pr-3 text-left"
              onClick={() => open(env.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    { label: env.isActive ? 'Deactivate' : 'Set Active', onSelect: () => void setActive(env.isActive ? null : env.id) },
                    { label: 'Edit', onSelect: () => open(env.id) },
                    { label: 'Duplicate', onSelect: () => void duplicate(env.id) },
                    { label: 'Export…', onSelect: () => useExportDialog.getState().open({ kind: 'environment', id: env.id, name: env.name }) },
                    'separator',
                    { label: 'Delete', danger: true, onSelect: () => void remove(env.id) },
                  ],
                });
              }}
            >
              {env.name}
            </button>
          </li>
        ))}
      </ul>
      {environments.length === 0 && <p className="px-3 py-2 text-xs text-muted">No environments yet.</p>}
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
    </div>
  );
}
