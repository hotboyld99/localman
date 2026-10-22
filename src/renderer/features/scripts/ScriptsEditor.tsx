import { useState } from 'react';
import type { RequestScripts } from '@shared/types/domain';
import { CodeEditor } from '../../components/code-editor';
import { POST_RESPONSE_SNIPPETS, PRE_REQUEST_SNIPPETS } from './snippets';

type Phase = 'preRequest' | 'tests';

const HINT: Record<Phase, string> = {
  preRequest: 'Runs before the request is sent. Collection and folder scripts run first.',
  tests: 'Runs after the response arrives. Use pm.test() for checks and pm.environment.set() to keep values.',
};

interface Props {
  scripts: RequestScripts;
  onChange(scripts: RequestScripts): void;
}

/** Pre-request / Post-response JavaScript with a snippet list (runs in the QuickJS sandbox). */
export function ScriptsEditor({ scripts, onChange }: Props) {
  const [phase, setPhase] = useState<Phase>(scripts.preRequest || !scripts.tests ? 'preRequest' : 'tests');
  const code = scripts[phase] ?? '';
  const snippets = phase === 'preRequest' ? PRE_REQUEST_SNIPPETS : POST_RESPONSE_SNIPPETS;
  const set = (value: string) => onChange({ ...scripts, [phase]: value || undefined });

  return (
    <div className="flex h-full min-h-60 flex-col">
      <div role="tablist" aria-label="Script phase" className="flex items-center gap-1 px-3 py-1.5 text-xs">
        {(['preRequest', 'tests'] as const).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={phase === p}
            onClick={() => setPhase(p)}
            className={`rounded px-2 py-0.5 ${phase === p ? 'bg-elevated text-text' : 'text-muted hover:text-text'}`}
          >
            {p === 'preRequest' ? 'Pre-request' : 'Post-response'}
            {scripts[p]?.trim() && <span className="ml-1 text-accent">●</span>}
          </button>
        ))}
        <span className="ml-3 truncate text-muted">{HINT[phase]}</span>
      </div>
      <div className="flex min-h-0 flex-1 border-t border-border">
        <div className="min-w-0 flex-1">
          <CodeEditor
            key={phase}
            ariaLabel={phase === 'preRequest' ? 'Pre-request script' : 'Post-response script'}
            language="javascript"
            value={code}
            onChange={set}
          />
        </div>
        <aside aria-label="Snippets" className="w-56 shrink-0 overflow-auto border-l border-border p-2 text-xs">
          <p className="mb-1 font-semibold text-muted">Snippets</p>
          {snippets.map((s) => (
            <button
              key={s.label}
              onClick={() => set(code.trim() ? `${code.replace(/\s+$/, '')}\n\n${s.code}` : s.code)}
              className="block w-full rounded px-1.5 py-1 text-left text-accent hover:bg-elevated"
            >
              {s.label}
            </button>
          ))}
        </aside>
      </div>
    </div>
  );
}
