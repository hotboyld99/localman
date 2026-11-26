import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, safeStorage, session, shell } from 'electron';
import { openDatabase } from './database/connection';
import { registerIpcHandlers } from './ipc';
import { installMenu } from './menu';
import { resolveWorkspacePaths } from './paths';
import { logger, setLogFile, setLogLevel } from './services/logger';
import { createCipher } from './security/secrets';
import { EnvironmentService } from './services/environment-service';
import { HistoryService } from './services/history-service';
import { CodegenService } from './services/codegen-service';
import { ExportService } from './services/export-service';
import { HttpService } from './services/http-service';
import { ImportService } from './services/import-service';
import { runImportWorker } from './workers/run-import-worker';
import { SessionService } from './services/session-service';
import { SettingsService } from './services/settings-service';
import { TempFiles } from './services/temp-files';
import { WorkspaceService } from './services/workspace-service';

// LOCALMAN_APPDATA lets e2e tests run against a throwaway directory.
const paths = resolveWorkspacePaths(process.platform, process.env['LOCALMAN_APPDATA'] ?? app.getPath('appData'));
app.setPath('userData', paths.root);
for (const dir of [paths.root, paths.backups, paths.logs, paths.certificates]) {
  mkdirSync(dir, { recursive: true });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#16181d',
    title: 'Localman',
    // macOS: no native title bar; the app header is the drag region (see .titlebar in index.css).
    ...(process.platform === 'darwin' && { titleBarStyle: 'hiddenInset' as const }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  // The renderer never navigates or opens windows; external links go to the OS browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

app.whenReady().then(async () => {
  // No remote permissions (camera, geolocation, notifications...) are ever needed.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));

  const database = openDatabase(paths.database);
  app.on('will-quit', () => database.close());
  const workspace = new WorkspaceService(database);
  await workspace.purgeDeleted().catch((err: unknown) => logger.error(`Purge failed: ${String(err)}`));

  // LOCALMAN_DISABLE_KEYCHAIN keeps e2e runs from touching the OS keychain.
  const cipher = createCipher(process.env['LOCALMAN_DISABLE_KEYCHAIN'] ? null : safeStorage);
  const environments = new EnvironmentService(database, cipher);
  const settings = new SettingsService(database);
  setLogFile(join(paths.logs, 'localman.log'));
  setLogLevel((await settings.get()).logLevel);
  settings.onChange((s) => setLogLevel(s.logLevel));
  const history = new HistoryService(database, settings);
  const temp = new TempFiles(join(app.getPath('temp'), `localman-${process.pid}`));
  app.on('will-quit', () => void temp.cleanup());
  const http = new HttpService({ workspace, environments, history, temp, settings, userAgent: `Localman/${app.getVersion()}` });

  const importer = new ImportService({
    workspace,
    environments,
    settings,
    parse: runImportWorker,
    emit: (importId, progress) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('import:progress', { importId, ...progress });
    },
  });

  const exporter = new ExportService({ workspace, environments, settings, exportedUsing: `Localman/${app.getVersion()}` });

  const codegen = new CodegenService({ workspace, environments });

  registerIpcHandlers(paths, {
    workspace,
    session: new SessionService(database),
    environments,
    history,
    http,
    temp,
    importer,
    exporter,
    codegen,
    settings,
    secretsEncrypted: cipher.available,
  });
  installMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
