import type {
  Environment,
  HistoryEntry,
  HistorySummary,
  HttpMethod,
  HttpRequest,
  HttpResponse,
  Id,
  RequestAuth,
  RequestScripts,
  TreeNode,
  Variable,
} from '../types/domain';
import type { AppSettings } from '../constants/settings';
import type { AppError } from '../types/errors';

/** Static information about the running app, exposed to the renderer. */
export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  dataDir: string;
  versions: { electron: string; chrome: string; node: string };
  /** False when the OS offers no keychain (secrets are then stored unencrypted). */
  secretsEncrypted: boolean;
  databaseBytes: number;
}

export type NodeKind = TreeNode['kind'];
export interface NodeRef {
  kind: NodeKind;
  id: Id;
}

/** New parent and position. For collections only `index` (position among collections) is used. */
export interface MoveTarget {
  collectionId: Id;
  folderId: Id | null;
  index: number;
}

export interface CreateFolderInput {
  collectionId: Id;
  parentFolderId: Id | null;
  name: string;
}

export interface CreateRequestInput {
  collectionId: Id;
  folderId: Id | null;
  /** Initial content, e.g. "Save As" of an unsaved tab. */
  request?: Partial<HttpRequest>;
}

/** A tab as persisted: `draft` is stored only when it differs from the saved request (or is unsaved). */
export interface TabSnapshot {
  id: Id;
  requestId: Id | null;
  draft: HttpRequest | null;
  isActive: boolean;
}

/** A tab as restored on startup, with the saved request loaded from the DB. */
export interface RestoredTab extends TabSnapshot {
  saved: HttpRequest | null;
}

/** Workspace layout restored on startup. */
export interface UiLayout {
  sidebarWidth: number;
  sidebarSection: 'collections' | 'environments' | 'history';
  expandedIds: Id[];
  selectedId: Id | null;
  /** Fraction of the editor column given to the request editor (rest is response). */
  requestPaneRatio: number;
}

/** Typed key/value settings stored in app_settings. */
export interface SettingsMap {
  'ui.layout': UiLayout;
  /** Last choices in the Generate Code dialog. */
  'codegen.prefs': { language: string; resolveVariables: boolean };
}

export interface HistoryQuery {
  search?: string;
  methods?: HttpMethod[];
  limit?: number;
  offset?: number;
}

export interface ImportAnalysisDto {
  format: string;
  names: string[];
  collections: number;
  folders: number;
  requests: number;
  variables: number;
  environments: number;
  warnings: string[];
}

export interface CodegenLanguage {
  id: string;
  name: string;
  /** Monaco language id for highlighting. */
  language: string;
}

export interface ImportProgressEvent {
  importId: string;
  phase: 'reading' | 'parsing' | 'importing';
  done: number;
  total: number;
}

/** One-way events main → renderer. */
export interface IpcEvents {
  'import:progress': ImportProgressEvent;
}
export type IpcEventName = keyof IpcEvents;
export const IPC_EVENTS: IpcEventName[] = ['import:progress'];

export interface ResponseChunk {
  data: Uint8Array;
  size: number;
  truncated: boolean;
}
export type SettingKey = keyof SettingsMap;

/**
 * Single source of truth for every IPC channel.
 * Each entry maps a channel name to its argument tuple and result type.
 * Main registers handlers against this map; preload exposes it as `window.api`.
 */
export interface IpcContract {
  'app:getInfo': { args: []; result: AppInfo };
  'workspace:tree': { args: []; result: TreeNode[] };
  'collections:create': { args: [name: string]; result: Id };
  'folders:create': { args: [input: CreateFolderInput]; result: Id };
  'requests:create': { args: [input: CreateRequestInput]; result: HttpRequest };
  'requests:get': { args: [id: Id]; result: HttpRequest };
  'requests:save': { args: [request: HttpRequest]; result: HttpRequest };
  'nodes:rename': { args: [ref: NodeRef, name: string]; result: undefined };
  'nodes:duplicate': { args: [ref: NodeRef]; result: Id };
  'nodes:delete': { args: [ref: NodeRef]; result: undefined };
  'nodes:restore': { args: [ref: NodeRef]; result: undefined };
  'nodes:move': { args: [ref: NodeRef, target: MoveTarget]; result: undefined };
  'nodes:getAuth': { args: [ref: NodeRef]; result: RequestAuth };
  'nodes:setAuth': { args: [ref: NodeRef, auth: RequestAuth]; result: undefined };
  'nodes:getScripts': { args: [ref: NodeRef]; result: RequestScripts };
  'nodes:setScripts': { args: [ref: NodeRef, scripts: RequestScripts]; result: undefined };
  'tabs:load': { args: []; result: RestoredTab[] };
  'tabs:save': { args: [tabs: TabSnapshot[]]; result: undefined };
  'dialog:openFile': { args: []; result: string | null };
  'clipboard:writeText': { args: [text: string]; result: undefined };
  'http:send': { args: [request: HttpRequest, sendId: string]; result: HttpResponse };
  'http:cancel': { args: [sendId: string]; result: undefined };
  'responses:read': { args: [tempId: string, maxBytes: number]; result: ResponseChunk };
  'responses:save': { args: [source: { tempId: string } | { text: string }, suggestedName: string]; result: boolean };
  'environments:list': { args: []; result: Environment[] };
  'environments:create': { args: [name: string]; result: Id };
  'environments:update': { args: [id: Id, patch: { name?: string; variables?: Variable[] }]; result: undefined };
  'environments:duplicate': { args: [id: Id]; result: Id };
  'environments:delete': { args: [id: Id]; result: undefined };
  'environments:setActive': { args: [id: Id | null]; result: undefined };
  'variables:globals': { args: []; result: Variable[] };
  'variables:saveGlobals': { args: [vars: Variable[]]; result: undefined };
  'variables:collection': { args: [collectionId: Id]; result: Variable[] };
  'variables:saveCollection': { args: [collectionId: Id, vars: Variable[]]; result: undefined };
  'history:list': { args: [query: HistoryQuery]; result: HistorySummary[] };
  'history:get': { args: [id: Id]; result: HistoryEntry };
  'history:delete': { args: [id: Id]; result: undefined };
  'history:clear': { args: []; result: undefined };
  'export:collection': { args: [collectionId: Id, options: { includeSecrets: boolean }]; result: boolean };
  'export:environment': { args: [environmentId: Id, options: { includeSecrets: boolean }]; result: boolean };
  'import:pickFile': { args: []; result: { importId: string; analysis: ImportAnalysisDto } | null };
  'import:analyzeText': { args: [text: string]; result: { importId: string; analysis: ImportAnalysisDto } };
  'settings:getApp': { args: []; result: AppSettings };
  'settings:updateApp': { args: [patch: Partial<AppSettings>]; result: AppSettings };
  'app:openFolder': { args: [which: 'data' | 'logs' | 'backups']; result: undefined };
  'backup:export': { args: [options: { includeSecrets: boolean }]; result: boolean };
  'backup:pick': { args: []; result: { importId: string; analysis: ImportAnalysisDto } | null };
  'import:run': { args: [importId: string, mode?: 'merge' | 'replace']; result: { collectionIds: Id[]; environmentIds: Id[]; requests: HttpRequest[] } };
  'codegen:languages': { args: []; result: CodegenLanguage[] };
  'codegen:generate': { args: [request: HttpRequest, generatorId: string, options: { resolveVariables: boolean }]; result: string };
  'import:discard': { args: [importId: string]; result: undefined };
  'settings:get': { args: [key: SettingKey]; result: unknown };
  'settings:set': { args: [key: SettingKey, value: unknown]; result: undefined };
}

export type IpcChannel = keyof IpcContract;
export type IpcArgs<C extends IpcChannel> = IpcContract[C]['args'];
export type IpcResult<C extends IpcChannel> = IpcContract[C]['result'];

/** Envelope used on the wire so errors keep their code across the process boundary. */
export type IpcEnvelope<T> = { ok: true; data: T } | { ok: false; error: AppError };

/** The API object the renderer sees as `window.api`. */
export interface ElectronAPI {
  app: {
    getInfo(): Promise<AppInfo>;
    /** Opens a workspace folder in the OS file manager. */
    openFolder(which: 'data' | 'logs' | 'backups'): Promise<void>;
    settings(): Promise<AppSettings>;
    updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  };
  backup: {
    /** Save dialog in main; false when cancelled. */
    export(options: { includeSecrets: boolean }): Promise<boolean>;
    /** Open dialog + analyze; null when cancelled. Then importer.run(importId, mode). */
    pick(): Promise<{ importId: string; analysis: ImportAnalysisDto } | null>;
  };
  workspace: {
    tree(): Promise<TreeNode[]>;
  };
  collections: {
    create(name: string): Promise<Id>;
  };
  folders: {
    create(input: CreateFolderInput): Promise<Id>;
  };
  requests: {
    create(input: CreateRequestInput): Promise<HttpRequest>;
    get(id: Id): Promise<HttpRequest>;
    save(request: HttpRequest): Promise<HttpRequest>;
  };
  nodes: {
    rename(ref: NodeRef, name: string): Promise<void>;
    duplicate(ref: NodeRef): Promise<Id>;
    delete(ref: NodeRef): Promise<void>;
    restore(ref: NodeRef): Promise<void>;
    move(ref: NodeRef, target: MoveTarget): Promise<void>;
    /** Auth of a collection or folder (inherited by requests set to "inherit"). */
    getAuth(ref: NodeRef): Promise<RequestAuth>;
    setAuth(ref: NodeRef, auth: RequestAuth): Promise<void>;
    /** Pre-request / post-response scripts of a collection or folder (run before the request's own). */
    getScripts(ref: NodeRef): Promise<RequestScripts>;
    setScripts(ref: NodeRef, scripts: RequestScripts): Promise<void>;
  };
  tabs: {
    load(): Promise<RestoredTab[]>;
    save(tabs: TabSnapshot[]): Promise<void>;
  };
  http: {
    /** Resolves variables, applies auth and sends from the main process. Rejects with an AppError. */
    send(request: HttpRequest, sendId: string): Promise<HttpResponse>;
    cancel(sendId: string): Promise<void>;
  };
  responses: {
    /** Reads up to `maxBytes` of a response body kept in a temp file. */
    read(tempId: string, maxBytes: number): Promise<ResponseChunk>;
    /** Save As dialog; resolves false when cancelled. */
    save(source: { tempId: string } | { text: string }, suggestedName: string): Promise<boolean>;
  };
  environments: {
    list(): Promise<Environment[]>;
    create(name: string): Promise<Id>;
    update(id: Id, patch: { name?: string; variables?: Variable[] }): Promise<void>;
    duplicate(id: Id): Promise<Id>;
    delete(id: Id): Promise<void>;
    setActive(id: Id | null): Promise<void>;
  };
  variables: {
    globals(): Promise<Variable[]>;
    saveGlobals(vars: Variable[]): Promise<void>;
    collection(collectionId: Id): Promise<Variable[]>;
    saveCollection(collectionId: Id, vars: Variable[]): Promise<void>;
  };
  history: {
    list(query: HistoryQuery): Promise<HistorySummary[]>;
    get(id: Id): Promise<HistoryEntry>;
    delete(id: Id): Promise<void>;
    clear(): Promise<void>;
  };
  importer: {
    /** Opens a file dialog in main and analyzes the chosen file; null when cancelled. Paths never come from the renderer. */
    pickFile(): Promise<{ importId: string; analysis: ImportAnalysisDto } | null>;
    analyzeText(text: string): Promise<{ importId: string; analysis: ImportAnalysisDto }>;
    /** Stores collections/environments; loose requests (cURL) are returned for the renderer to open as tabs. */
    run(importId: string, mode?: 'merge' | 'replace'): Promise<{ collectionIds: Id[]; environmentIds: Id[]; requests: HttpRequest[] }>;
    discard(importId: string): Promise<void>;
  };
  codegen: {
    languages(): Promise<CodegenLanguage[]>;
    /** Auth inheritance is applied; variables are resolved only when asked (secrets included). */
    generate(request: HttpRequest, generatorId: string, options: { resolveVariables: boolean }): Promise<string>;
  };
  exporter: {
    /** Postman Collection v2.1 via a Save dialog in main; false when cancelled. */
    collection(collectionId: Id, options: { includeSecrets: boolean }): Promise<boolean>;
    /** Postman Environment via a Save dialog in main; false when cancelled. */
    environment(environmentId: Id, options: { includeSecrets: boolean }): Promise<boolean>;
  };
  events: {
    /** Subscribes to a main-process event; returns an unsubscribe function. */
    on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
  };
  clipboard: {
    /** Written by main: renderer permissions (incl. clipboard) are denied. */
    writeText(text: string): Promise<void>;
  };
  dialog: {
    /** Native file picker; resolves to an absolute path, or null when cancelled. */
    openFile(): Promise<string | null>;
  };
  settings: {
    get<K extends SettingKey>(key: K): Promise<SettingsMap[K] | null>;
    set<K extends SettingKey>(key: K, value: SettingsMap[K]): Promise<void>;
  };
}
