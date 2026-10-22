import { contextBridge, ipcRenderer } from 'electron';
import { IPC_EVENTS } from '@shared/ipc/contract';
import type {
  ElectronAPI,
  IpcArgs,
  IpcChannel,
  IpcEnvelope,
  IpcResult,
  SettingKey,
  SettingsMap,
} from '@shared/ipc/contract';

async function invoke<C extends IpcChannel>(channel: C, ...args: IpcArgs<C>): Promise<IpcResult<C>> {
  const res = (await ipcRenderer.invoke(channel, ...args)) as IpcEnvelope<IpcResult<C>>;
  if (res.ok) return res.data;
  // Plain object (not Error) so code/details survive the context bridge.
  throw res.error;
}

const api: ElectronAPI = {
  app: {
    getInfo: () => invoke('app:getInfo'),
    openFolder: (which) => invoke('app:openFolder', which),
    settings: () => invoke('settings:getApp'),
    updateSettings: (patch) => invoke('settings:updateApp', patch),
  },
  backup: {
    export: (options) => invoke('backup:export', options),
    pick: () => invoke('backup:pick'),
  },
  workspace: {
    tree: () => invoke('workspace:tree'),
  },
  collections: {
    create: (name) => invoke('collections:create', name),
  },
  folders: {
    create: (input) => invoke('folders:create', input),
  },
  requests: {
    create: (input) => invoke('requests:create', input),
    get: (id) => invoke('requests:get', id),
    save: (request) => invoke('requests:save', request),
  },
  nodes: {
    rename: (ref, name) => invoke('nodes:rename', ref, name),
    duplicate: (ref) => invoke('nodes:duplicate', ref),
    delete: (ref) => invoke('nodes:delete', ref),
    restore: (ref) => invoke('nodes:restore', ref),
    move: (ref, target) => invoke('nodes:move', ref, target),
    getAuth: (ref) => invoke('nodes:getAuth', ref),
    setAuth: (ref, auth) => invoke('nodes:setAuth', ref, auth),
    getScripts: (ref) => invoke('nodes:getScripts', ref),
    setScripts: (ref, scripts) => invoke('nodes:setScripts', ref, scripts),
  },
  tabs: {
    load: () => invoke('tabs:load'),
    save: (tabs) => invoke('tabs:save', tabs),
  },
  http: {
    send: (request, sendId) => invoke('http:send', request, sendId),
    cancel: (sendId) => invoke('http:cancel', sendId),
  },
  responses: {
    read: (tempId, maxBytes) => invoke('responses:read', tempId, maxBytes),
    save: (source, name) => invoke('responses:save', source, name),
  },
  environments: {
    list: () => invoke('environments:list'),
    create: (name) => invoke('environments:create', name),
    update: (id, patch) => invoke('environments:update', id, patch),
    duplicate: (id) => invoke('environments:duplicate', id),
    delete: (id) => invoke('environments:delete', id),
    setActive: (id) => invoke('environments:setActive', id),
  },
  variables: {
    globals: () => invoke('variables:globals'),
    saveGlobals: (vars) => invoke('variables:saveGlobals', vars),
    collection: (id) => invoke('variables:collection', id),
    saveCollection: (id, vars) => invoke('variables:saveCollection', id, vars),
  },
  history: {
    list: (query) => invoke('history:list', query),
    get: (id) => invoke('history:get', id),
    delete: (id) => invoke('history:delete', id),
    clear: () => invoke('history:clear'),
  },
  importer: {
    pickFile: () => invoke('import:pickFile'),
    analyzeText: (text) => invoke('import:analyzeText', text),
    run: (importId, mode) => invoke('import:run', importId, mode),
    discard: (importId) => invoke('import:discard', importId),
  },
  codegen: {
    languages: () => invoke('codegen:languages'),
    generate: (request, generatorId, options) => invoke('codegen:generate', request, generatorId, options),
  },
  exporter: {
    collection: (id, options) => invoke('export:collection', id, options),
    environment: (id, options) => invoke('export:environment', id, options),
  },
  events: {
    on: (event, listener) => {
      if (!IPC_EVENTS.includes(event)) throw new Error(`Unknown event ${event}`);
      const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => listener(payload as never);
      ipcRenderer.on(event, handler);
      return () => ipcRenderer.removeListener(event, handler);
    },
  },
  clipboard: {
    writeText: (text) => invoke('clipboard:writeText', text),
  },
  dialog: {
    openFile: () => invoke('dialog:openFile'),
  },
  settings: {
    get: <K extends SettingKey>(key: K) => invoke('settings:get', key) as Promise<SettingsMap[K] | null>,
    set: (key, value) => invoke('settings:set', key, value),
  },
};

contextBridge.exposeInMainWorld('api', api);
