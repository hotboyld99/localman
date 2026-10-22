import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import type { editor } from 'monaco-editor';
import type { FormDataField, KeyValue, RawLanguage, RequestBody } from '@shared/types/domain';
import { formatJson, minifyJson, validateJson } from '@shared/utils/json-body';
import { CodeEditor } from '../../components/code-editor';
import { KeyValueTable } from '../../components/KeyValueTable';
import { showError } from '../../stores/toast-store';
import { Select } from './fields';
import { shortcut } from '../../app/platform';

const TYPES: { value: RequestBody['type']; label: string }[] = [
  { value: 'none', label: 'none' },
  { value: 'form-data', label: 'form-data' },
  { value: 'urlencoded', label: 'x-www-form-urlencoded' },
  { value: 'raw', label: 'raw' },
  { value: 'binary', label: 'binary' },
];

const LANGUAGES: { value: RawLanguage; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'text', label: 'Text' },
  { value: 'xml', label: 'XML' },
  { value: 'html', label: 'HTML' },
  { value: 'javascript', label: 'JavaScript' },
];

const MONACO_LANGUAGE: Record<RawLanguage, string> = {
  json: 'json',
  text: 'plaintext',
  xml: 'xml',
  html: 'html',
  javascript: 'javascript',
};

const newKv = (patch: Partial<KeyValue>): KeyValue => ({
  id: crypto.randomUUID(),
  key: '',
  value: '',
  description: '',
  enabled: true,
  ...patch,
});
const newField = (patch: Partial<FormDataField>): FormDataField => ({ ...newKv({}), kind: 'text', ...patch });

interface Props {
  body: RequestBody;
  onChange(body: RequestBody): void;
}

export function BodyEditor({ body, onChange }: Props) {
  // Content of other body types survives switching back and forth while this tab is open.
  const stash = useRef(new Map<RequestBody['type'], RequestBody>());
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);

  const switchType = (type: RequestBody['type']) => {
    stash.current.set(body.type, body);
    const kept = stash.current.get(type);
    if (kept) return onChange(kept);
    const fields = body.type === 'form-data' || body.type === 'urlencoded' ? body.fields : [];
    if (type === 'raw') onChange({ type, language: 'json', content: '' });
    else if (type === 'form-data') onChange({ type, fields: fields.map((f) => ({ ...newField(f), kind: 'text' })) });
    else if (type === 'urlencoded') onChange({ type, fields: fields.map((f) => newKv({ ...f, id: f.id })) });
    else if (type === 'binary') onChange({ type, filePath: '' });
    else onChange({ type: 'none' });
  };

  const format = () => {
    if (body.type !== 'raw') return;
    if (body.language === 'json') {
      const r = formatJson(body.content);
      if (r.ok) onChange({ ...body, content: r.text });
      else showError({ code: 'VALIDATION_ERROR', message: 'Invalid JSON', details: r.error });
    } else {
      void editorRef.current?.getAction('editor.action.formatDocument')?.run();
    }
  };
  const onFormatShortcut = useEffectEvent(format);

  // Cmd/Ctrl+Shift+F formats the body.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        onFormatShortcut();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const jsonState = useMemo(
    () => (body.type === 'raw' && body.language === 'json' ? validateJson(body.content) : null),
    [body],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-4 px-3 py-2 text-xs" role="radiogroup" aria-label="Body type">
        {TYPES.map((t) => (
          <label key={t.value} className="flex items-center gap-1.5">
            <input type="radio" name="body-type" checked={body.type === t.value} onChange={() => switchType(t.value)} />
            {t.label}
          </label>
        ))}
        {body.type === 'raw' && (
          <div className="ml-auto flex items-center gap-2">
            {jsonState && (
              <span className={jsonState.ok ? 'text-emerald-400' : 'text-red-400'} title={jsonState.ok ? '' : jsonState.error}>
                {jsonState.ok ? 'Valid JSON' : 'Invalid JSON'}
              </span>
            )}
            {body.language !== 'text' && body.language !== 'xml' && (
              <button className="text-muted hover:text-text" onClick={format} title={`Format (${shortcut('F', { shift: true })})`}>
                Format
              </button>
            )}
            {body.language === 'json' && (
              <button
                className="text-muted hover:text-text"
                onClick={() => {
                  const r = minifyJson(body.content);
                  if (r.ok) onChange({ ...body, content: r.text });
                }}
              >
                Minify
              </button>
            )}
            <Select
              aria-label="Raw language"
              value={body.language}
              onChange={(e) => onChange({ ...body, language: e.target.value as RawLanguage })}
            >
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {body.type === 'none' && <p className="p-3 text-xs text-muted">This request does not have a body.</p>}
        {body.type === 'raw' && (
          <div className="h-full min-h-40 border-t border-border">
            <CodeEditor
              ariaLabel="Request body"
              language={MONACO_LANGUAGE[body.language]}
              value={body.content}
              onChange={(content) => onChange({ ...body, content })}
              onMount={(ed) => {
                editorRef.current = ed;
              }}
            />
          </div>
        )}
        {body.type === 'urlencoded' && (
          <KeyValueTable label="Form field" rows={body.fields} newRow={newKv} onChange={(fields) => onChange({ ...body, fields })} />
        )}
        {body.type === 'form-data' && (
          <KeyValueTable<FormDataField>
            label="Form field"
            rows={body.fields}
            newRow={newField}
            onChange={(fields) => onChange({ ...body, fields })}
            renderKeyExtra={(row, update) => (
              <select
                aria-label={`Type of ${row.key || 'field'}`}
                value={row.kind}
                onChange={(e) => update({ kind: e.target.value as 'text' | 'file', value: '' })}
                className="bg-transparent px-1 text-[10px] text-muted outline-none"
              >
                <option value="text">Text</option>
                <option value="file">File</option>
              </select>
            )}
            renderValue={(row, update) =>
              row.kind === 'file' ? (
                <FilePicker path={row.value} onPick={(value) => update({ value })} />
              ) : (
                <input
                  aria-label="Form field value"
                  className="w-full min-w-0 bg-transparent px-2 py-1 font-mono text-xs outline-none select-text focus:bg-elevated"
                  value={row.value}
                  onChange={(e) => update({ value: e.target.value })}
                />
              )
            }
          />
        )}
        {body.type === 'binary' && (
          <div className="p-3">
            <FilePicker path={body.filePath} onPick={(filePath) => onChange({ ...body, filePath })} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Picks a file in the main process; only its path is kept (contents are streamed at send time). */
function FilePicker({ path, onPick }: { path: string; onPick(path: string): void }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-2 py-1 text-xs">
      <button
        className="shrink-0 rounded border border-border px-2 py-0.5 hover:bg-elevated"
        onClick={() =>
          window.api.dialog
            .openFile()
            .then((p) => p && onPick(p))
            .catch(showError)
        }
      >
        {path ? 'Change…' : 'Select file…'}
      </button>
      <span className="truncate font-mono text-muted select-text" title={path}>
        {path || 'No file selected'}
      </span>
    </div>
  );
}
