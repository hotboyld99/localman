import { useState } from 'react';
import { create } from 'zustand';
import type { Id } from '@shared/types/domain';
import { Button, Modal } from '../../components/Modal';
import { showError, useToasts } from '../../stores/toast-store';

type Target = { kind: 'collection' | 'environment'; id: Id; name: string };

export const useExportDialog = create<{ target: Target | null; open(t: Target): void; close(): void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));

/** Export a collection (Postman v2.1) or an environment (Postman Environment). */
export function ExportDialog() {
  const target = useExportDialog((s) => s.target);
  return target ? <Content key={target.id} target={target} /> : null;
}

function Content({ target }: { target: Target }) {
  const close = useExportDialog((s) => s.close);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const saved =
        target.kind === 'collection'
          ? await window.api.exporter.collection(target.id, { includeSecrets })
          : await window.api.exporter.environment(target.id, { includeSecrets });
      if (saved) {
        useToasts.getState().show({ kind: 'info', message: `Exported “${target.name}”.` });
        close();
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Export ${target.name}`}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => void run()}>
            Export…
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-xs">
        <p>
          <span className="text-muted">Format:</span> {target.kind === 'collection' ? 'Postman Collection v2.1' : 'Postman Environment'}
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={includeSecrets} onChange={(e) => setIncludeSecrets(e.target.checked)} />
          Include secret variable values
        </label>
        {includeSecrets && (
          <p role="alert" className="rounded border border-amber-500/40 bg-amber-500/10 p-2 text-amber-400">
            Secret values will be written to the file in plain text. Anyone with the file can read them.
          </p>
        )}
      </div>
    </Modal>
  );
}
