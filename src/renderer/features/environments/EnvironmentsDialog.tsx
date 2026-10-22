import { useState } from 'react';
import { create } from 'zustand';
import type { Id, Variable } from '@shared/types/domain';
import { Button, Modal } from '../../components/Modal';
import { useEnvironments } from '../../stores/environment-store';
import { VariablesTable } from './VariablesTable';

export const GLOBALS = 'globals';

/** Which environment the manager dialog shows; null = closed. */
export const useEnvironmentDialog = create<{ selected: Id | null; open(id: Id): void; close(): void }>((set) => ({
  selected: null,
  open: (id) => set({ selected: id }),
  close: () => set({ selected: null }),
}));

interface Draft {
  name: string;
  variables: Variable[];
}

/** Edit environments and globals. Edits are kept per environment until Save. */
export function EnvironmentsDialog() {
  const { selected, open, close } = useEnvironmentDialog();
  const { environments, globals, update, saveGlobals, create: createEnv } = useEnvironments();
  const [drafts, setDrafts] = useState<Record<Id, Draft>>({});

  if (!selected) return null;
  const source = (id: Id): Draft | undefined =>
    id === GLOBALS ? { name: 'Globals', variables: globals } : environments.find((e) => e.id === id);
  const current = drafts[selected] ?? source(selected);
  const dirtyIds = Object.keys(drafts);
  const edit = (patch: Partial<Draft>) => current && setDrafts({ ...drafts, [selected]: { ...current, ...patch } });

  const saveAll = async () => {
    let ok = true;
    for (const [id, d] of Object.entries(drafts)) {
      ok = (id === GLOBALS ? await saveGlobals(d.variables) : await update(id, { name: d.name, variables: d.variables })) && ok;
    }
    if (ok) {
      setDrafts({});
      close();
    }
  };

  return (
    <Modal
      title="Environments"
      width={860}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>{dirtyIds.length ? 'Discard' : 'Close'}</Button>
          <Button variant="primary" disabled={!dirtyIds.length} onClick={() => void saveAll()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex h-[50vh] gap-4">
        <nav aria-label="Environment list" className="flex w-48 shrink-0 flex-col gap-0.5 overflow-auto border-r border-border pr-2 text-xs">
          {[{ id: GLOBALS, name: 'Globals', isActive: false }, ...environments].map((e) => (
            <button
              key={e.id}
              aria-current={e.id === selected}
              onClick={() => open(e.id)}
              className={`flex items-center justify-between rounded px-2 py-1 text-left ${e.id === selected ? 'bg-accent/20' : 'hover:bg-elevated'}`}
            >
              <span className={`truncate ${e.id === GLOBALS ? 'italic' : ''}`}>{drafts[e.id]?.name ?? e.name}</span>
              {drafts[e.id] ? <span className="text-accent">•</span> : e.isActive && <span className="text-emerald-400">✓</span>}
            </button>
          ))}
          <button
            className="mt-2 rounded px-2 py-1 text-left text-accent hover:bg-elevated"
            onClick={() => void createEnv('New Environment').then((id) => id && open(id))}
          >
            + New Environment
          </button>
        </nav>
        {current ? (
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {selected !== GLOBALS && (
              <input
                aria-label="Environment name"
                value={current.name}
                onChange={(e) => edit({ name: e.target.value })}
                className="rounded border border-border bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent"
              />
            )}
            {selected === GLOBALS && <p className="text-xs text-muted">Global variables are available in every request.</p>}
            <div className="min-h-0 flex-1 overflow-auto">
              <VariablesTable label="Variable" vars={current.variables} onChange={(variables) => edit({ variables })} />
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted">Environment not found.</p>
        )}
      </div>
    </Modal>
  );
}
