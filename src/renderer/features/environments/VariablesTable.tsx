import { useState } from 'react';
import type { Variable } from '@shared/types/domain';
import { KeyValueTable } from '../../components/KeyValueTable';

const newVariable = (patch: Partial<Variable>): Variable => ({
  id: crypto.randomUUID(),
  key: '',
  value: '',
  enabled: true,
  isSecret: false,
  ...patch,
});

const cell = 'min-w-0 w-full bg-transparent px-2 py-1 font-mono text-xs outline-none focus:bg-elevated select-text';

/** Enable | Variable | Value | Secret. Secret values are masked until revealed. */
export function VariablesTable({ vars, onChange, label }: { vars: Variable[]; onChange(vars: Variable[]): void; label: string }) {
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  return (
    <KeyValueTable<Variable>
      label={label}
      rows={vars}
      onChange={onChange}
      newRow={newVariable}
      showDescription={false}
      renderValue={(row, update) => {
        const hidden = row.isSecret && !revealed.has(row.id);
        return (
          <div className="flex items-center">
            <input
              aria-label={`${label} value`}
              type={hidden ? 'password' : 'text'}
              className={cell}
              value={row.value}
              onChange={(e) => update({ value: e.target.value })}
            />
            {row.isSecret && (
              <button
                aria-label={hidden ? `Reveal ${row.key}` : `Hide ${row.key}`}
                className="px-1 text-[10px] text-muted hover:text-text"
                onClick={() => {
                  const next = new Set(revealed);
                  if (hidden) next.add(row.id);
                  else next.delete(row.id);
                  setRevealed(next);
                }}
              >
                {hidden ? 'Show' : 'Hide'}
              </button>
            )}
          </div>
        );
      }}
      extraColumn={{
        header: 'Secret',
        render: (row, update) => (
          <input
            type="checkbox"
            aria-label={`Secret ${row.key}`}
            checked={row.isSecret}
            onChange={(e) => update({ isSecret: e.target.checked })}
          />
        ),
      }}
    />
  );
}
