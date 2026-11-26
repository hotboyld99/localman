import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { VariableInput } from '../features/environments/VariableInput';

export interface KvRow {
  id: string;
  key: string;
  value: string;
  description?: string;
  enabled: boolean;
}

interface Props<T extends KvRow> {
  rows: T[];
  onChange(rows: T[]): void;
  /** Creates a row when the user types into the trailing empty row. */
  newRow(patch: Partial<T>): T;
  label: string;
  keySuggestions?: string[];
  valueSuggestions?(key: string): string[] | undefined;
  /** Replaces the default value input (e.g. file picker for form-data). */
  renderValue?(row: T, update: (patch: Partial<T>) => void): ReactNode;
  /** Extra cell after the key (e.g. text/file switch). */
  renderKeyExtra?(row: T, update: (patch: Partial<T>) => void): ReactNode;
  showDescription?: boolean;
  /** One more column after Value/Description (e.g. the Secret toggle of variables). */
  extraColumn?: { header: string; render(row: T, update: (patch: Partial<T>) => void): ReactNode };
}

const cell = 'min-w-0 w-full bg-transparent px-2 py-1 font-mono text-xs outline-none focus:bg-elevated select-text';

/** Editable Enable | Key | Value | Description table with an always-present empty row for adding. */
export function KeyValueTable<T extends KvRow>(props: Props<T>) {
  const { rows, onChange, newRow, label, keySuggestions, valueSuggestions, showDescription = true } = props;
  const listId = useId();
  const tableRef = useRef<HTMLTableElement>(null);
  // After typing into the empty row, continue typing in the row it created.
  const focusNext = useRef<{ id: string; field: 'key' | 'value' } | null>(null);
  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const input = tableRef.current?.querySelector<HTMLInputElement>(
      `[data-row="${target.id}"][data-field="${target.field}"]`,
    );
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  });
  const update = (id: string, patch: Partial<T>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (id: string) => onChange(rows.filter((r) => r.id !== id));
  const add = (patch: Partial<T>, field: 'key' | 'value') => {
    const row = newRow(patch);
    focusNext.current = { id: row.id, field };
    onChange([...rows, row]);
  };

  return (
    <table ref={tableRef} aria-label={label} className="w-full table-fixed border-collapse text-xs">
      <thead>
        <tr className="text-left text-muted">
          <th className="w-8" />
          <th className="px-2 py-1 font-normal">Key</th>
          <th className="px-2 py-1 font-normal">Value</th>
          {showDescription && <th className="px-2 py-1 font-normal">Description</th>}
          {props.extraColumn && <th className="w-16 px-2 py-1 font-normal">{props.extraColumn.header}</th>}
          <th className="w-8" />
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const patch = (p: Partial<T>) => update(row.id, p);
          const values = valueSuggestions?.(row.key);
          return (
            <tr key={row.id} className={`group border-t border-border ${row.enabled ? '' : 'opacity-50'}`}>
              <td className="text-center">
                <input
                  type="checkbox"
                  aria-label={`Enable ${row.key || 'row'}`}
                  checked={row.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked } as Partial<T>)}
                />
              </td>
              <td className="border-l border-border">
                <div className="flex items-center">
                  <input
                    aria-label={`${label} key`}
                    data-row={row.id}
                    data-field="key"
                    className={cell}
                    value={row.key}
                    list={keySuggestions ? `${listId}-keys` : undefined}
                    onChange={(e) => patch({ key: e.target.value } as Partial<T>)}
                  />
                  {props.renderKeyExtra?.(row, patch)}
                </div>
              </td>
              <td className="border-l border-border">
                {props.renderValue ? (
                  props.renderValue(row, patch)
                ) : (
                  <>
                    <VariableInput
                      aria-label={`${label} value`}
                      data-row={row.id}
                      data-field="value"
                      className={cell}
                      value={row.value}
                      list={values ? `${listId}-v-${row.id}` : undefined}
                      onChange={(value) => patch({ value } as Partial<T>)}
                    />
                    {values && (
                      <datalist id={`${listId}-v-${row.id}`}>
                        {values.map((v) => (
                          <option key={v} value={v} />
                        ))}
                      </datalist>
                    )}
                  </>
                )}
              </td>
              {showDescription && (
                <td className="border-l border-border">
                  <input
                    aria-label={`${label} description`}
                    className={cell}
                    value={row.description ?? ''}
                    onChange={(e) => patch({ description: e.target.value } as Partial<T>)}
                  />
                </td>
              )}
              {props.extraColumn && <td className="border-l border-border text-center">{props.extraColumn.render(row, patch)}</td>}
              <td className="text-center">
                <button
                  aria-label={`Remove ${row.key || 'row'}`}
                  onClick={() => remove(row.id)}
                  className="invisible text-muted group-hover:visible hover:text-red-400"
                >
                  ×
                </button>
              </td>
            </tr>
          );
        })}
        <tr className="border-t border-b border-border">
          <td />
          <td className="border-l border-border">
            <div className="flex items-center">
              <input
                aria-label={`New ${label} key`}
                placeholder="Key"
                className={cell}
                value=""
                list={keySuggestions ? `${listId}-keys` : undefined}
                onChange={(e) => add({ key: e.target.value } as Partial<T>, 'key')}
              />
              {/* eslint-disable-next-line react-hooks/refs -- add() runs only from the extra's event handlers */}
              {props.renderKeyExtra?.(newRow({}), (p) => add(p, 'key'))}
            </div>
          </td>
          <td className="border-l border-border">
            <input
              aria-label={`New ${label} value`}
              placeholder="Value"
              className={cell}
              value=""
              onChange={(e) => add({ value: e.target.value } as Partial<T>, 'value')}
            />
          </td>
          {showDescription && <td className="border-l border-border" />}
          {props.extraColumn && <td className="border-l border-border" />}
          <td />
        </tr>
      </tbody>
      {keySuggestions && (
        <datalist id={`${listId}-keys`}>
          {keySuggestions.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      )}
    </table>
  );
}
