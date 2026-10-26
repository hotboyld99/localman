import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { AppInfo } from '@shared/ipc/contract';
import { HISTORY_LIMITS } from '@shared/constants/settings';
import { shortcut } from '../../app/platform';
import { Button, Modal } from '../../components/Modal';
import { useHistory } from '../../stores/history-store';
import { useSettings } from '../../stores/settings-store';
import { showError } from '../../stores/toast-store';
import { Choice, FontInput, Row, Toggle } from './controls';
import { DataSection } from './DataSection';

// Suggestions only; any installed font (or CSS stack) can be typed.
const UI_FONTS = ['system-ui', 'Inter', 'Roboto', 'Helvetica Neue', 'Segoe UI', 'Arial', 'Ubuntu', 'Noto Sans'];
const CODE_FONTS = ['ui-monospace', 'JetBrains Mono', 'Fira Code', 'SF Mono', 'Menlo', 'Monaco', 'Consolas', 'Cascadia Code', 'Source Code Pro', 'Courier New'];

const SECTIONS = ['General', 'Requests', 'History', 'Data', 'Privacy', 'Shortcuts', 'About'] as const;
type Section = (typeof SECTIONS)[number];

export const useSettingsDialog = create<{ section: Section | null; open(section?: Section): void; close(): void }>((set) => ({
  section: null,
  open: (section = 'General') => set({ section }),
  close: () => set({ section: null }),
}));

export function SettingsDialog() {
  const { section, open, close } = useSettingsDialog();
  if (!section) return null;
  return (
    <Modal title="Settings" width={820} onClose={close}>
      <div className="flex h-[60vh] gap-4">
        <nav aria-label="Settings sections" className="flex w-36 shrink-0 flex-col gap-0.5 border-r border-border pr-2 text-xs">
          {SECTIONS.map((s) => (
            <button
              key={s}
              aria-current={s === section}
              onClick={() => open(s)}
              className={`rounded px-2 py-1.5 text-left ${s === section ? 'bg-accent/20 text-text' : 'text-muted hover:bg-elevated hover:text-text'}`}
            >
              {s}
            </button>
          ))}
        </nav>
        <section aria-label={section} className="min-w-0 flex-1 overflow-auto pr-1">
          {section === 'General' && <General />}
          {section === 'Requests' && <Requests />}
          {section === 'History' && <History />}
          {section === 'Data' && <DataSection />}
          {section === 'Privacy' && <Privacy />}
          {section === 'Shortcuts' && <Shortcuts />}
          {section === 'About' && <About />}
        </section>
      </div>
    </Modal>
  );
}

function General() {
  const { settings, update } = useSettings();
  return (
    <div>
      <Row label="Theme">
        <Choice
          label="Theme"
          value={settings.theme}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            { value: 'system', label: 'System' },
          ]}
          onChange={(theme) => void update({ theme })}
        />
      </Row>
      <Row label="Font size" hint="Interface and editors">
        <Choice
          label="Font size"
          value={settings.fontSize}
          options={[11, 12, 13, 14, 15, 16, 18].map((n) => ({ value: n, label: `${n}px` }))}
          onChange={(fontSize) => void update({ fontSize })}
        />
      </Row>
      <Row label="Font family" hint="Pick or type a CSS font list, e.g. Inter, sans-serif. Empty = default">
        <FontInput label="Font family" value={settings.fontFamily} suggestions={UI_FONTS} onChange={(fontFamily) => void update({ fontFamily })} />
      </Row>
      <Row label="Code font" hint="Editors, URL bar and other monospace fields">
        <FontInput label="Code font" value={settings.codeFontFamily} suggestions={CODE_FONTS} onChange={(codeFontFamily) => void update({ codeFontFamily })} />
      </Row>
      <Row label="Auto save requests" hint="Saves edits to saved requests 500 ms after you stop typing">
        <Toggle label="Auto save requests" checked={settings.autoSave} onChange={(autoSave) => void update({ autoSave })} />
      </Row>
    </div>
  );
}

function Requests() {
  const { settings, update } = useSettings();
  return (
    <div>
      <Row label="Request timeout" hint="Requests can override this in their Settings tab">
        <Choice
          label="Request timeout"
          value={settings.requestTimeoutMs}
          options={[5_000, 10_000, 30_000, 60_000, 120_000, 300_000].map((ms) => ({ value: ms, label: `${ms / 1000} seconds` }))}
          onChange={(requestTimeoutMs) => void update({ requestTimeoutMs })}
        />
      </Row>
      <Row label="Automatically follow redirects">
        <Toggle label="Automatically follow redirects" checked={settings.followRedirects} onChange={(followRedirects) => void update({ followRedirects })} />
      </Row>
      <Row label="Max redirects">
        <Choice
          label="Max redirects"
          value={settings.maxRedirects}
          options={[1, 3, 5, 10, 20, 50].map((n) => ({ value: n, label: String(n) }))}
          onChange={(maxRedirects) => void update({ maxRedirects })}
        />
      </Row>
      <Row label="SSL certificate verification" hint="Turn off only for local or self-signed servers you trust">
        <Toggle label="SSL certificate verification" checked={settings.verifySsl} onChange={(verifySsl) => void update({ verifySsl })} />
      </Row>
    </div>
  );
}

function History() {
  const { settings, update } = useSettings();
  const clear = useHistory((s) => s.clear);
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      <Row label="Max history" hint="Oldest entries are removed beyond this">
        <Choice
          label="Max history"
          value={settings.historyLimit}
          options={HISTORY_LIMITS.map((n) => ({ value: n, label: n === null ? 'Unlimited' : String(n) }))}
          onChange={(historyLimit) => void update({ historyLimit })}
        />
      </Row>
      <Row label="Clear history" hint="Deletes all request history">
        <Button
          variant="danger"
          onClick={() => {
            if (!confirming) return setConfirming(true);
            setConfirming(false);
            void clear();
          }}
          onBlur={() => setConfirming(false)}
        >
          {confirming ? 'Click again to confirm' : 'Clear history'}
        </Button>
      </Row>
      <Row label="Log level" hint="Production default: warn. Secrets are never logged.">
        <Choice
          label="Log level"
          value={settings.logLevel}
          options={(['error', 'warn', 'info', 'debug'] as const).map((l) => ({ value: l, label: l }))}
          onChange={(logLevel) => void update({ logLevel })}
        />
      </Row>
    </div>
  );
}

function Privacy() {
  return (
    <div className="flex flex-col gap-2 py-2 text-sm">
      <p>All workspace data is stored locally on this computer.</p>
      <p>No account required.</p>
      <p>No cloud synchronization.</p>
      <p>No analytics or telemetry.</p>
      <p className="mt-3 text-xs text-muted">
        The only network traffic Localman makes is the requests you send. Response previews never load remote content.
      </p>
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  [shortcut('↵'), 'Send request'],
  [shortcut('S'), 'Save request'],
  [shortcut('N'), 'New request'],
  [shortcut('W'), 'Close tab'],
  [shortcut('P'), 'Quick open'],
  [shortcut('K'), 'Global search'],
  [shortcut(','), 'Settings'],
  [shortcut('F', { shift: true }), 'Format body'],
  ['F2', 'Rename in sidebar'],
];

function Shortcuts() {
  return (
    <table aria-label="Keyboard shortcuts" className="w-full text-xs">
      <tbody>
        {SHORTCUTS.map(([keys, action]) => (
          <tr key={action} className="border-b border-border">
            <td className="py-2">{action}</td>
            <td className="py-2 text-right">
              <kbd className="rounded border border-border bg-elevated px-1.5 py-0.5 font-sans">{keys}</kbd>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function About() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    window.api.app.getInfo().then(setInfo, showError);
  }, []);
  if (!info) return null;
  return (
    <div className="py-2 text-xs">
      <h3 className="text-base font-semibold">Localman {info.version}</h3>
      <p className="mt-1 text-muted">Local-first API client. No login, no cloud, no telemetry.</p>
      <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-1">
        <dt className="text-muted">Electron</dt>
        <dd>{info.versions.electron}</dd>
        <dt className="text-muted">Chromium</dt>
        <dd>{info.versions.chrome}</dd>
        <dt className="text-muted">Node.js</dt>
        <dd>{info.versions.node}</dd>
        <dt className="text-muted">Platform</dt>
        <dd>{info.platform}</dd>
      </dl>
    </div>
  );
}
