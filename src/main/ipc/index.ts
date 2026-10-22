import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, shell } from 'electron';
import type { WorkspacePaths } from '../paths';
import type { EnvironmentService } from '../services/environment-service';
import type { HistoryService } from '../services/history-service';
import type { HttpService } from '../services/http-service';
import type { CodegenService } from '../services/codegen-service';
import type { ExportFile, ExportService } from '../services/export-service';
import type { ImportService } from '../services/import-service';
import type { SessionService } from '../services/session-service';
import type { SettingsService } from '../services/settings-service';
import type { TempFiles } from '../services/temp-files';
import type { WorkspaceService } from '../services/workspace-service';
import { handle } from './handle';

export interface Services {
  workspace: WorkspaceService;
  session: SessionService;
  environments: EnvironmentService;
  history: HistoryService;
  http: HttpService;
  temp: TempFiles;
  importer: ImportService;
  exporter: ExportService;
  codegen: CodegenService;
  settings: SettingsService;
  secretsEncrypted: boolean;
}

/** Save dialog in main; the renderer never supplies a path to write to. */
async function saveFile(file: ExportFile, dir?: string): Promise<boolean> {
  const win = BrowserWindow.getFocusedWindow();
  const options = { defaultPath: dir ? join(dir, file.fileName) : file.fileName, filters: [{ name: 'JSON', extensions: ['json'] }] };
  const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
  if (res.canceled || !res.filePath) return false;
  await writeFile(res.filePath, file.contents);
  return true;
}

const SETTING_KEYS = new Set<string>(['ui.layout', 'history.limit', 'codegen.prefs']);

function assertSettingKey(key: unknown): void {
  if (typeof key !== 'string' || !SETTING_KEYS.has(key)) {
    throw { code: 'VALIDATION_ERROR', message: `Unknown setting ${String(key)}` };
  }
}

export function registerIpcHandlers(paths: WorkspacePaths, services: Services): void {
  const { workspace, session, environments, history, http, temp, importer, exporter, codegen, settings } = services;
  handle('app:getInfo', async () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    dataDir: paths.root,
    versions: { electron: process.versions.electron ?? '', chrome: process.versions.chrome ?? '', node: process.versions.node },
    secretsEncrypted: services.secretsEncrypted,
    databaseBytes: (await stat(paths.database).catch(() => ({ size: 0 }))).size,
  }));
  handle('app:openFolder', async (which) => {
    const dir = which === 'logs' ? paths.logs : which === 'backups' ? paths.backups : paths.root;
    await shell.openPath(dir);
  });
  handle('settings:getApp', () => settings.get());
  handle('settings:updateApp', (patch) => settings.update(patch));
  handle('backup:export', async (options) => saveFile(await exporter.backup(options?.includeSecrets === true), paths.backups));
  handle('backup:pick', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const options = { defaultPath: paths.backups, properties: ['openFile' as const], filters: [{ name: 'Localman backup', extensions: ['json'] }] };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = res.filePaths[0];
    return res.canceled || !path ? null : importer.analyze({ path });
  });

  handle('workspace:tree', () => workspace.getTree());
  handle('collections:create', (name) => workspace.createCollection(name));
  handle('folders:create', (input) => workspace.createFolder(input));
  handle('requests:create', (input) => workspace.createRequest(input));
  handle('requests:get', (id) => workspace.getRequest(id));
  handle('requests:save', (request) => workspace.saveRequest(request));
  handle('nodes:rename', (ref, name) => workspace.rename(ref, name));
  handle('nodes:duplicate', (ref) => workspace.duplicate(ref));
  handle('nodes:delete', (ref) => workspace.delete(ref));
  handle('nodes:restore', (ref) => workspace.restore(ref));
  handle('nodes:move', (ref, target) => workspace.move(ref, target));
  handle('nodes:getAuth', (ref) => workspace.getContainerAuth(ref));
  handle('nodes:setAuth', (ref, auth) => workspace.setContainerAuth(ref, auth));
  handle('nodes:getScripts', (ref) => workspace.getContainerScripts(ref));
  handle('nodes:setScripts', (ref, scripts) => workspace.setContainerScripts(ref, scripts));

  handle('clipboard:writeText', (text) => clipboard.writeText(String(text)));
  handle('dialog:openFile', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const options = { properties: ['openFile' as const] };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  handle('http:send', (request, sendId) => http.send(request, sendId));
  handle('http:cancel', (sendId) => http.cancel(sendId));
  handle('responses:read', (tempId, maxBytes) => temp.read(tempId, maxBytes));
  handle('responses:save', async (source, suggestedName) => {
    const win = BrowserWindow.getFocusedWindow();
    const options = { defaultPath: suggestedName.replace(/[\\/:*?"<>|]/g, '_') };
    const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return false;
    await temp.saveTo(res.filePath, source);
    return true;
  });

  handle('environments:list', () => environments.list());
  handle('environments:create', (name) => environments.create(name));
  handle('environments:update', (id, patch) => environments.update(id, patch));
  handle('environments:duplicate', (id) => environments.duplicate(id));
  handle('environments:delete', (id) => environments.remove(id));
  handle('environments:setActive', (id) => environments.setActive(id));
  handle('variables:globals', () => environments.globals());
  handle('variables:saveGlobals', (vars) => environments.saveGlobals(vars));
  handle('variables:collection', (id) => environments.collectionVariables(id));
  handle('variables:saveCollection', (id, vars) => environments.saveCollectionVariables(id, vars));

  handle('history:list', (query) => history.list(query));
  handle('history:get', (id) => history.get(id));
  handle('history:delete', (id) => history.delete(id));
  handle('history:clear', () => history.clear());

  handle('codegen:languages', () => codegen.languages());
  handle('codegen:generate', (request, id, options) => codegen.generate(request, id, options));
  handle('export:collection', async (id, options) => saveFile(await exporter.collection(id, options?.includeSecrets === true)));
  handle('export:environment', async (id, options) => saveFile(await exporter.environment(id, options?.includeSecrets === true)));
  handle('import:pickFile', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const options = {
      properties: ['openFile' as const],
      filters: [
        { name: 'Postman Collection / Environment', extensions: ['json'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    };
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    const path = res.filePaths[0];
    return res.canceled || !path ? null : importer.analyze({ path });
  });
  handle('import:analyzeText', (text) => {
    if (typeof text !== 'string' || !text.trim()) throw { code: 'VALIDATION_ERROR', message: 'Nothing to import' };
    return importer.analyze({ text });
  });
  handle('import:run', (importId, mode) => importer.run(importId, mode === 'replace' ? 'replace' : 'merge'));
  handle('import:discard', (importId) => importer.discard(importId));

  handle('tabs:load', () => session.loadTabs());
  handle('tabs:save', (tabs) => session.saveTabs(tabs));
  handle('settings:get', (key) => {
    assertSettingKey(key);
    return session.getSetting(key);
  });
  handle('settings:set', (key, value) => {
    assertSettingKey(key);
    return session.setSetting(key, value);
  });
}
