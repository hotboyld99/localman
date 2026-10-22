import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { CodegenLanguage } from '@shared/ipc/contract';
import type { HttpRequest } from '@shared/types/domain';
import { toAppError } from '@shared/types/errors';
import { CodeEditor } from '../../components/code-editor';
import { Button, Modal } from '../../components/Modal';
import { showError, useToasts } from '../../stores/toast-store';

/** The request snapshot to generate code for; null = closed. */
export const useCodeDialog = create<{ request: HttpRequest | null; open(r: HttpRequest): void; close(): void }>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));

export function CodeDialog() {
  const request = useCodeDialog((s) => s.request);
  return request ? <Content request={request} /> : null;
}

let languagesCache: CodegenLanguage[] | null = null;

function Content({ request }: { request: HttpRequest }) {
  const close = useCodeDialog((s) => s.close);
  const [languages, setLanguages] = useState<CodegenLanguage[]>(languagesCache ?? []);
  const [language, setLanguage] = useState<string | null>(null);
  const [resolve, setResolve] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Load languages and the last used choices once.
  useEffect(() => {
    void Promise.all([languagesCache ?? window.api.codegen.languages(), window.api.settings.get('codegen.prefs')]).then(([list, prefs]) => {
      languagesCache = list;
      setLanguages(list);
      setLanguage(prefs && list.some((l) => l.id === prefs.language) ? prefs.language : (list[0]?.id ?? null));
      setResolve(prefs?.resolveVariables ?? false);
    }, showError);
  }, []);

  useEffect(() => {
    if (!language) return;
    let current = true;
    window.api.codegen.generate(request, language, { resolveVariables: resolve }).then(
      (c) => {
        if (!current) return;
        setCode(c);
        setError(null);
      },
      (err: unknown) => current && setError(toAppError(err).message),
    );
    void window.api.settings.set('codegen.prefs', { language, resolveVariables: resolve }).catch(() => undefined);
    return () => {
      current = false;
    };
  }, [request, language, resolve]);

  const meta = languages.find((l) => l.id === language);
  const copy = () =>
    window.api.clipboard
      .writeText(code)
      .then(() => useToasts.getState().show({ kind: 'info', message: 'Code copied' }, 1500))
      .catch(showError);

  return (
    <Modal
      title="Generate Code"
      width={960}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Close</Button>
          <Button variant="primary" onClick={() => void copy()} disabled={!code}>
            Copy Code
          </Button>
        </>
      }
    >
      <div className="flex h-[60vh] gap-3">
        <ul aria-label="Languages" role="listbox" className="w-48 shrink-0 overflow-auto border-r border-border pr-2 text-xs">
          {languages.map((l) => (
            <li key={l.id}>
              <button
                role="option"
                aria-selected={l.id === language}
                onClick={() => setLanguage(l.id)}
                className={`w-full rounded px-2 py-1 text-left ${l.id === language ? 'bg-accent/20 text-text' : 'text-muted hover:bg-elevated hover:text-text'}`}
              >
                {l.name}
              </button>
            </li>
          ))}
        </ul>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={resolve} onChange={(e) => setResolve(e.target.checked)} />
              Resolve environment variables
            </label>
            {resolve && <span className="text-amber-400">Secret values are included in the code.</span>}
          </div>
          <div className="min-h-0 flex-1 rounded border border-border">
            {error ? (
              <p role="alert" className="p-3 text-xs text-red-400">
                {error}
              </p>
            ) : (
              <CodeEditor ariaLabel="Generated code" language={meta?.language ?? 'plaintext'} value={code} readOnly />
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
