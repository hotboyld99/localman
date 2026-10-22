import { join } from 'node:path';

export interface WorkspacePaths {
  root: string;
  database: string;
  backups: string;
  logs: string;
  certificates: string;
}

/**
 * Workspace location per platform:
 *  macOS   ~/Library/Application Support/Localman
 *  Windows %APPDATA%/Localman
 *  Linux   ~/.config/localman
 * `appData` is Electron's app.getPath('appData').
 */
export function resolveWorkspacePaths(platform: string, appData: string): WorkspacePaths {
  const root = join(appData, platform === 'linux' ? 'localman' : 'Localman');
  return {
    root,
    database: join(root, 'localman.db'),
    backups: join(root, 'backups'),
    logs: join(root, 'logs'),
    certificates: join(root, 'certificates'),
  };
}
