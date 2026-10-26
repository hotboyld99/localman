import { useId, useState, type ReactNode } from 'react';

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-3 text-xs">
      <div>
        <div>{label}</div>
        {hint && <div className="mt-0.5 text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-elevated border border-border'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-4.5' : 'left-0.5'}`} />
    </button>
  );
}

export function Choice<T extends string | number | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(v: T): void;
}) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)?.value as T)}
      className="rounded border border-border bg-bg px-2 py-1 text-xs outline-none focus:border-accent"
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Free-text font-family with suggestions (native datalist); commits on blur or Enter, empty = default. */
export function FontInput({ label, value, suggestions, onChange }: { label: string; value: string; suggestions: string[]; onChange(v: string): void }) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  const commit = () => draft.trim() !== value && onChange(draft.trim());
  return (
    <>
      <input
        aria-label={label}
        list={id}
        value={draft}
        placeholder="Default"
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        style={{ fontFamily: draft || undefined }}
        className="w-56 rounded border border-border bg-bg px-2 py-1 text-xs outline-none select-text focus:border-accent"
      />
      <datalist id={id}>
        {suggestions.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
    </>
  );
}
