import { _electron as electron } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronAPI } from '../../src/shared/ipc/contract';

export type ApiWindow = { api: ElectronAPI; require?: unknown };

/** Launches the built app against a throwaway data dir so e2e never touches the real workspace. */
export function launch(appData = mkdtempSync(join(tmpdir(), 'localman-e2e-'))) {
  // ELECTRON_RUN_AS_NODE leaks in from VS Code terminals and would start Electron as plain Node.
  const env = Object.fromEntries(
    Object.entries({ ...process.env, LOCALMAN_APPDATA: appData, LOCALMAN_DISABLE_KEYCHAIN: '1' }).filter(
      (e): e is [string, string] => e[0] !== 'ELECTRON_RUN_AS_NODE' && e[1] !== undefined,
    ),
  );
  return electron.launch({ args: ['.'], env });
}
