import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { ImportAnalysisDto, ImportProgressEvent } from '@shared/ipc/contract';
import { toAppError, type AppError } from '@shared/types/errors';
import { Button, Modal } from '../../components/Modal';
import { useEnvironments } from '../../stores/environment-store';
import { useTabs } from '../../stores/tabs-store';
import { useToasts } from '../../stores/toast-store';
import { useWorkspace } from '../../stores/workspace-store';

export const useImportDialog = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));

type Step =
  | { kind: 'source'; error?: AppError }
  | { kind: 'analyzing' }
  | { kind: 'preview'; importId: string; analysis: ImportAnalysisDto }
  | { kind: 'importing'; importId: string };

const PHASE_LABEL: Record<ImportProgressEvent['phase'], string> = {
  reading: 'Reading file…',
  parsing: 'Parsing collection…',
  importing: 'Importing requests…',
};

export function ImportDialog() {
  const open = useImportDialog((s) => s.open);
  return open ? <Wizard /> : null;
}

/** Select file (or paste) → Analyze → Preview → Import. */
function Wizard() {
  const hide = useImportDialog((s) => s.hide);
  const [step, setStep] = useState<Step>({ kind: 'source' });
  const [text, setText] = useState('');
  const [progress, setProgress] = useState<ImportProgressEvent | null>(null);

  useEffect(() => window.api.events.on('import:progress', setProgress), []);

  const close = () => {
    if (step.kind === 'preview') void window.api.importer.discard(step.importId);
    if (step.kind !== 'importing') hide();
  };

  const analyze = async (fromText: boolean) => {
    setStep({ kind: 'analyzing' });
    setProgress(null);
    try {
      const res = fromText ? await window.api.importer.analyzeText(text) : await window.api.importer.pickFile();
      setStep(res ? { kind: 'preview', ...res } : { kind: 'source' });
    } catch (err) {
      setStep({ kind: 'source', error: toAppError(err) });
    }
  };

  const runImport = async (importId: string) => {
    setStep({ kind: 'importing', importId });
    try {
      const { collectionIds, environmentIds, requests } = await window.api.importer.run(importId);
      for (const r of requests) useTabs.getState().newTab(r);
      await Promise.all([useWorkspace.getState().load(), useEnvironments.getState().load()]);
      for (const id of collectionIds) useWorkspace.getState().setExpanded(id, true);
      if (collectionIds[0]) useWorkspace.getState().select(collectionIds[0]);
      const parts = [
        collectionIds.length && `${collectionIds.length} collection${collectionIds.length > 1 ? 's' : ''}`,
        environmentIds.length && `${environmentIds.length} environment${environmentIds.length > 1 ? 's' : ''}`,
        requests.length && `${requests.length} request${requests.length > 1 ? 's' : ''}`,
      ].filter(Boolean);
      useToasts.getState().show({ kind: 'info', message: `Imported ${parts.join(' and ')}.` });
      hide();
    } catch (err) {
      setStep({ kind: 'source', error: toAppError(err) });
    }
  };

  const busy = step.kind === 'analyzing' || step.kind === 'importing';
  const footer =
    step.kind === 'preview' ? (
      <>
        <Button
          onClick={() => {
            void window.api.importer.discard(step.importId);
            setStep({ kind: 'source' });
          }}
        >
          Back
        </Button>
        <Button variant="primary" data-autofocus onClick={() => void runImport(step.importId)}>
          Import
        </Button>
      </>
    ) : step.kind === 'source' ? (
      <>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!text.trim()} onClick={() => void analyze(true)}>
          Continue
        </Button>
      </>
    ) : undefined;

  return (
    <Modal title="Import" width={560} onClose={close} footer={footer}>
      {step.kind === 'source' && (
        <div className="flex flex-col gap-3 text-xs">
          <Button variant="primary" className="self-start" onClick={() => void analyze(false)}>
            Choose file…
          </Button>
          <p className="text-muted">Postman Collection v2.0 / v2.1 or Postman Environment (.json). Or paste Postman JSON or a cURL command below.</p>
          <textarea
            aria-label="Raw text"
            placeholder="curl -X POST 'https://api.example.com/login' -H 'Content-Type: application/json' -d '{...}'"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className="h-40 resize-none rounded border border-border bg-bg p-2 font-mono outline-none select-text focus:border-accent"
          />
          {step.error && (
            <p role="alert" className="text-red-400">
              {step.error.message}
            </p>
          )}
        </div>
      )}
      {busy && <ProgressView progress={progress} />}
      {step.kind === 'preview' && <Preview analysis={step.analysis} />}
    </Modal>
  );
}

function ProgressView({ progress }: { progress: ImportProgressEvent | null }) {
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="flex flex-col gap-2 py-4 text-xs" role="status">
      <p>
        {progress ? PHASE_LABEL[progress.phase] : 'Starting…'}{' '}
        {progress?.phase === 'importing' ? `${progress.done} / ${progress.total}` : progress?.phase === 'reading' ? `${pct}%` : ''}
      </p>
      <div className="h-1.5 overflow-hidden rounded bg-elevated">
        <div className="h-full bg-accent transition-[width]" style={{ width: `${progress?.phase === 'parsing' ? 100 : pct}%` }} />
      </div>
    </div>
  );
}

function Preview({ analysis }: { analysis: ImportAnalysisDto }) {
  const counts: [string, number][] = [
    ['Collections', analysis.collections],
    ['Folders', analysis.folders],
    ['Requests', analysis.requests],
    ['Variables', analysis.variables],
    ['Environments', analysis.environments],
  ];
  return (
    <div className="flex flex-col gap-3 text-xs">
      <p>
        <span className="text-muted">Format:</span> {analysis.format}
      </p>
      {analysis.names.length > 0 && (
        <p className="truncate">
          <span className="text-muted">Name:</span> {analysis.names.join(', ')}
        </p>
      )}
      <dl aria-label="Import summary" className="grid grid-cols-5 gap-2">
        {counts.map(([label, n]) => (
          <div key={label} className="rounded border border-border p-2 text-center">
            <dt className="text-muted">{label}</dt>
            <dd className="text-base font-semibold">{n.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      {analysis.warnings.length > 0 && (
        <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2">
          <p className="mb-1 font-semibold text-amber-400">Warnings</p>
          <ul className="list-disc pl-4 text-muted">
            {analysis.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
