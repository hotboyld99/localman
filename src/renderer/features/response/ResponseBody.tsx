import { useEffect, useMemo, useState } from 'react';
import type { editor } from 'monaco-editor';
import type { HttpResponse } from '@shared/types/domain';
import { jsonPathAt, valueAtPath } from '@shared/utils/json-path';
import { formatBytes, formatXml } from '@shared/utils/response-format';
import { CodeEditor } from '../../components/code-editor';
import { Button } from '../../components/Modal';
import { showError, useToasts } from '../../stores/toast-store';

type Mode = 'pretty' | 'raw' | 'preview';
type Kind = 'json' | 'xml' | 'html' | 'javascript' | 'text';

/** Above this, file-backed text is only shown on request and truncated. */
const VIEW_RAW_BYTES = 2 * 1024 * 1024;
const IMAGE_PREVIEW_BYTES = 20 * 1024 * 1024;

function kindOf(contentType: string): Kind {
  const ct = contentType.toLowerCase();
  if (/json/.test(ct)) return 'json';
  if (/html/.test(ct)) return 'html';
  if (/xml/.test(ct)) return 'xml';
  if (/javascript|ecmascript/.test(ct)) return 'javascript';
  return 'text';
}

function prettify(text: string, kind: Kind): { text: string; language: string } {
  if (kind === 'json') {
    try {
      return { text: JSON.stringify(JSON.parse(text), null, 2), language: 'json' };
    } catch {
      return { text, language: 'json' };
    }
  }
  if (kind === 'xml') return { text: formatXml(text), language: 'xml' };
  return { text, language: kind === 'text' ? 'plaintext' : kind };
}

const copy = (text: string, what: string) =>
  window.api.clipboard
    .writeText(text)
    .then(() => useToasts.getState().show({ kind: 'info', message: `${what} copied` }, 1500))
    .catch(showError);

export function suggestedFileName(response: HttpResponse): string {
  const last = new URL(response.url).pathname.split('/').filter(Boolean).at(-1) ?? 'response';
  const ext: Record<Kind, string> = { json: '.json', xml: '.xml', html: '.html', javascript: '.js', text: '.txt' };
  return /\.\w+$/.test(last) ? last : last + (response.body.kind === 'file' && response.body.binary ? '' : ext[kindOf(response.contentType)]);
}

function saveResponse(response: HttpResponse) {
  const source = response.body.kind === 'file' ? { tempId: response.body.tempId } : { text: response.body.text };
  void window.api.responses.save(source, suggestedFileName(response)).catch(showError);
}

export function ResponseBody({ response }: { response: HttpResponse }) {
  const kind = kindOf(response.contentType);
  const [mode, setMode] = useState<Mode>('pretty');
  const body = response.body;

  if (body.kind === 'file' && body.binary) return <BinaryBody response={response} tempId={body.tempId} />;
  if (body.kind === 'file') return <LargeTextBody response={response} tempId={body.tempId} />;

  const modes: Mode[] = kind === 'html' ? ['pretty', 'raw', 'preview'] : ['pretty', 'raw'];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 px-3 py-1.5 text-xs">
        {modes.map((m) => (
          <button
            key={m}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`rounded px-2 py-0.5 capitalize ${mode === m ? 'bg-elevated text-text' : 'text-muted hover:text-text'}`}
          >
            {m}
          </button>
        ))}
        <span className="flex-1" />
        <button className="text-muted hover:text-text" onClick={() => copy(body.text, 'Response')}>
          Copy
        </button>
        <button className="ml-2 text-muted hover:text-text" onClick={() => saveResponse(response)}>
          Save to File
        </button>
      </div>
      <div className="min-h-0 flex-1 border-t border-border">
        {mode === 'preview' ? (
          // No scripts, and the page CSP blocks remote loads: preview stays offline.
          <iframe title="Response preview" sandbox="" srcDoc={body.text} className="h-full w-full bg-white" />
        ) : mode === 'pretty' ? (
          <PrettyText text={body.text} kind={kind} />
        ) : (
          <CodeEditor ariaLabel="Raw response" language="plaintext" value={body.text} readOnly />
        )}
      </div>
    </div>
  );
}

function PrettyText({ text, kind }: { text: string; kind: Kind }) {
  const pretty = useMemo(() => prettify(text, kind), [text, kind]);
  const [path, setPath] = useState<string | null>(null);

  const onMount = (ed: editor.IStandaloneCodeEditor) => {
    if (pretty.language !== 'json') return;
    const pathAtCursor = () => {
      const model = ed.getModel();
      const pos = ed.getPosition();
      return model && pos ? jsonPathAt(model.getValue(), model.getOffsetAt(pos)) : '';
    };
    ed.onDidChangeCursorPosition(() => setPath(pathAtCursor()));
    ed.addAction({
      id: 'localman.copyJsonPath',
      label: 'Copy JSON Path',
      contextMenuGroupId: 'localman',
      run: () => void copy(pathAtCursor(), 'JSON path'),
    });
    ed.addAction({
      id: 'localman.copyJsonValue',
      label: 'Copy Value',
      contextMenuGroupId: 'localman',
      run: () => {
        try {
          const value = valueAtPath(JSON.parse(ed.getModel()?.getValue() ?? 'null'), pathAtCursor());
          void copy(typeof value === 'string' ? value : JSON.stringify(value, null, 2), 'Value');
        } catch (err) {
          showError(err);
        }
      },
    });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <CodeEditor ariaLabel="Response body" language={pretty.language} value={pretty.text} readOnly onMount={onMount} />
      </div>
      {path !== null && (
        <div className="flex items-center gap-2 border-t border-border px-3 py-1 font-mono text-[11px] text-muted">
          <span className="truncate select-text" aria-label="JSON path">
            {path || '(root)'}
          </span>
          {path && (
            <button className="shrink-0 hover:text-text" onClick={() => void copy(path, 'JSON path')}>
              Copy path
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function LargeTextBody({ response, tempId }: { response: HttpResponse; tempId: string }) {
  const [raw, setRaw] = useState<{ text: string; truncated: boolean } | null>(null);
  const viewRaw = () =>
    window.api.responses
      .read(tempId, VIEW_RAW_BYTES)
      .then((c) => setRaw({ text: new TextDecoder().decode(c.data), truncated: c.truncated }))
      .catch(showError);

  if (raw) {
    return (
      <div className="flex h-full flex-col">
        {raw.truncated && (
          <p className="border-b border-border px-3 py-1 text-xs text-amber-400">
            Showing the first {formatBytes(VIEW_RAW_BYTES)} of {formatBytes(response.sizeBytes)}. Save to file for the full body.
          </p>
        )}
        <div className="min-h-0 flex-1">
          <CodeEditor ariaLabel="Raw response" language="plaintext" value={raw.text} readOnly />
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <p className="font-semibold text-amber-400">Large response detected</p>
      <p className="text-xs text-muted">{formatBytes(response.sizeBytes)} — not rendered automatically to keep the app responsive.</p>
      <div className="flex gap-2">
        <Button onClick={() => void viewRaw()}>View Raw</Button>
        <Button variant="primary" onClick={() => saveResponse(response)}>
          Save to File
        </Button>
      </div>
    </div>
  );
}

function BinaryBody({ response, tempId }: { response: HttpResponse; tempId: string }) {
  const isImage = /^image\//i.test(response.contentType);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!isImage || response.sizeBytes > IMAGE_PREVIEW_BYTES) return;
    let url: string | null = null;
    window.api.responses
      .read(tempId, IMAGE_PREVIEW_BYTES)
      .then((c) => {
        url = URL.createObjectURL(new Blob([c.data as Uint8Array<ArrayBuffer>], { type: response.contentType }));
        setSrc(url);
      })
      .catch(showError);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [isImage, tempId, response.contentType, response.sizeBytes]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
      {src ? (
        <img src={src} alt="Response preview" className="max-h-[70%] max-w-full object-contain" />
      ) : (
        <p className="text-xs text-muted">
          Binary response ({response.contentType || 'unknown type'}, {formatBytes(response.sizeBytes)})
        </p>
      )}
      <Button variant="primary" onClick={() => saveResponse(response)}>
        Save As…
      </Button>
    </div>
  );
}
