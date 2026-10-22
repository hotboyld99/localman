import { useEffect, useState } from 'react';
import type { AppInfo, ImportAnalysisDto } from '@shared/ipc/contract';
import { formatBytes } from '@shared/utils/response-format';
import { Button } from '../../components/Modal';
import { useEnvironments } from '../../stores/environment-store';
import { useHistory } from '../../stores/history-store';
import { useSettings } from '../../stores/settings-store';
import { showError, useToasts } from '../../stores/toast-store';
import { useWorkspace } from '../../stores/workspace-store';
import { Row, Toggle } from './controls';

type Restore = { importId: string; analysis: ImportAnalysisDto; mode: 'merge' | 'replace' };

/** Storage location, logs, backup and restore. */
export function DataSection() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [restore, setRestore] = useState<Restore | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.api.app.getInfo().then(setInfo, showError);
  }, []);

  const backup = async () => {
    const saved = await window.api.backup.export({ includeSecrets }).catch(showError);
    if (saved) useToasts.getState().show({ kind: 'info', message: 'Backup saved.' });
  };

  const pick = async () => {
    const res = await window.api.backup.pick().catch(showError);
    if (res) setRestore({ ...res, mode: 'merge' });
  };

  const runRestore = async (r: Restore) => {
    setBusy(true);
    try {
      await window.api.importer.run(r.importId, r.mode);
      await Promise.all([
        useWorkspace.getState().load(),
        useEnvironments.getState().load(),
        useSettings.getState().load(),
        useHistory.getState().load(),
      ]);
      useToasts.getState().show({ kind: 'info', message: r.mode === 'replace' ? 'Workspace restored from backup.' : 'Backup merged into the workspace.' });
      setRestore(null);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Row label="Data location" hint={info?.dataDir}>
        <Button onClick={() => void window.api.app.openFolder('data')}>Open folder</Button>
      </Row>
      <Row label="Database size" hint="localman.db (SQLite)">
        <span className="text-muted">{info ? formatBytes(info.databaseBytes) : '…'}</span>
      </Row>
      <Row
        label="Secret encryption"
        hint={info?.secretsEncrypted === false ? 'No OS keychain available: secret values are stored unencrypted.' : 'Secret values are encrypted with the OS keychain.'}
      >
        <span className={info?.secretsEncrypted === false ? 'text-amber-400' : 'text-emerald-400'}>
          {info ? (info.secretsEncrypted ? 'On' : 'Unavailable') : '…'}
        </span>
      </Row>
      <Row label="Logs" hint="Application log (localman.log)">
        <Button onClick={() => void window.api.app.openFolder('logs')}>Open logs</Button>
      </Row>

      <h3 className="mt-5 mb-1 text-xs font-semibold">Backup</h3>
      <Row label="Include secret values" hint="Secrets are written in plain text when included.">
        <Toggle label="Include secret values" checked={includeSecrets} onChange={setIncludeSecrets} />
      </Row>
      {includeSecrets && (
        <p role="alert" className="my-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-400">
          Anyone with the backup file will be able to read your tokens and passwords.
        </p>
      )}
      <Row label="Back up all collections, environments, variables and settings" hint="Saved as localman-backup.json">
        <Button variant="primary" onClick={() => void backup()}>
          Backup Data…
        </Button>
      </Row>

      <h3 className="mt-5 mb-1 text-xs font-semibold">Restore</h3>
      {!restore ? (
        <Row label="Restore from a Localman backup file">
          <Button onClick={() => void pick()}>Restore Backup…</Button>
        </Row>
      ) : (
        <div className="mt-2 flex flex-col gap-3 rounded border border-border p-3 text-xs" aria-label="Restore preview">
          <p>
            Collections: <strong>{restore.analysis.collections}</strong> · Requests: <strong>{restore.analysis.requests}</strong> · Environments:{' '}
            <strong>{restore.analysis.environments}</strong>
          </p>
          {restore.analysis.warnings.map((w) => (
            <p key={w} className="text-amber-400">
              {w}
            </p>
          ))}
          <label className="flex items-center gap-2">
            <input type="radio" name="restore-mode" checked={restore.mode === 'merge'} onChange={() => setRestore({ ...restore, mode: 'merge' })} />
            Merge — add the backup next to the current data
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="restore-mode" checked={restore.mode === 'replace'} onChange={() => setRestore({ ...restore, mode: 'replace' })} />
            Replace existing data
          </label>
          {restore.mode === 'replace' && (
            <p role="alert" className="text-red-400">
              All current collections, environments and global variables will be deleted and replaced. Settings are restored too.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                void window.api.importer.discard(restore.importId);
                setRestore(null);
              }}
            >
              Cancel
            </Button>
            <Button variant={restore.mode === 'replace' ? 'danger' : 'primary'} disabled={busy} onClick={() => void runRestore(restore)}>
              {restore.mode === 'replace' ? 'Replace and Restore' : 'Restore'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
