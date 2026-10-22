import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { VariableInput } from '../environments/VariableInput';

/** Small labelled form controls shared by the request editor panels. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-3 text-xs">
      <span className="w-28 shrink-0 text-muted">{label}</span>
      {children}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      spellCheck={false}
      {...props}
      className={`min-w-0 flex-1 rounded border border-border bg-bg px-2 py-1 font-mono text-xs outline-none select-text focus:border-accent ${props.className ?? ''}`}
    />
  );
}

const fieldClass = 'rounded border border-border bg-bg px-2 py-1 font-mono text-xs outline-none select-text focus:border-accent';

/** Text field that highlights {{variables}}. */
export function VarInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange(v: string): void }) {
  return <VariableInput spellCheck={false} {...props} wrapperClassName="flex-1" className={fieldClass} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`rounded border border-border bg-bg px-2 py-1 text-xs outline-none focus:border-accent ${props.className ?? ''}`}
    />
  );
}
