/**
 * Normalized internal domain model. The UI, database and HTTP engine depend on these types only;
 * Postman/cURL/OpenAPI formats are converted at the importer/exporter boundary.
 */

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export type Id = string;

export interface KeyValue {
  id: Id;
  key: string;
  value: string;
  description?: string;
  enabled: boolean;
}

export type RequestAuth =
  | { type: 'none' }
  | { type: 'inherit' }
  | { type: 'bearer'; token: string }
  | { type: 'basic'; username: string; password: string }
  | { type: 'apikey'; key: string; value: string; addTo: 'header' | 'query' };

export type RawLanguage = 'json' | 'text' | 'xml' | 'html' | 'javascript';

export interface FormDataField {
  id: Id;
  key: string;
  enabled: boolean;
  description?: string;
  /** For `file`, value is an absolute path read by the main process at send time. */
  kind: 'text' | 'file';
  value: string;
  contentType?: string;
}

export type RequestBody =
  | { type: 'none' }
  | { type: 'raw'; language: RawLanguage; content: string }
  | { type: 'form-data'; fields: FormDataField[] }
  | { type: 'urlencoded'; fields: KeyValue[] }
  | { type: 'binary'; filePath: string };

export interface RequestScripts {
  preRequest?: string;
  tests?: string;
}

export interface RequestSettings {
  /** Overrides the global timeout when set. */
  timeoutMs?: number;
  followRedirects?: boolean;
  maxRedirects?: number;
  verifySsl?: boolean;
}

export interface HttpRequest {
  id: Id;
  collectionId: Id | null;
  folderId: Id | null;
  name: string;
  method: HttpMethod;
  url: string;
  params: KeyValue[];
  headers: KeyValue[];
  auth: RequestAuth;
  body: RequestBody;
  scripts: RequestScripts;
  settings: RequestSettings;
  description: string;
  sortOrder: number;
}

export interface Variable {
  id: Id;
  key: string;
  value: string;
  enabled: boolean;
  isSecret: boolean;
}

export interface Collection {
  id: Id;
  name: string;
  description: string;
  auth: RequestAuth;
  scripts: RequestScripts;
  variables: Variable[];
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Folder {
  id: Id;
  collectionId: Id;
  parentFolderId: Id | null;
  name: string;
  description: string;
  auth: RequestAuth;
  scripts: RequestScripts;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Environment {
  id: Id;
  name: string;
  isActive: boolean;
  variables: Variable[];
  createdAt: number;
  updatedAt: number;
}

/** Lightweight node for the sidebar tree; request bodies are not loaded until a request is opened. */
export type TreeNode =
  | { kind: 'collection'; id: Id; name: string; sortOrder: number }
  | { kind: 'folder'; id: Id; collectionId: Id; parentId: Id | null; name: string; sortOrder: number }
  | {
      kind: 'request';
      id: Id;
      collectionId: Id;
      folderId: Id | null;
      name: string;
      method: HttpMethod;
      url: string;
      sortOrder: number;
    };

/** Request after variable resolution, scripts and auth applied; input to HTTP engine and code generators. */
export interface ResolvedHttpRequest {
  method: HttpMethod;
  url: string;
  /** Enabled headers only, auth already applied. */
  headers: { key: string; value: string }[];
  /** Disabled form fields already removed. */
  body: RequestBody;
}

export interface ResponseTimings {
  dns?: number;
  tcp?: number;
  tls?: number;
  ttfb?: number;
  download?: number;
  total: number;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: { key: string; value: string }[];
  contentType: string;
  /** Small text bodies are inlined; large or binary ones stay in a main-process temp file. */
  body: { kind: 'text'; text: string } | { kind: 'file'; tempId: string; binary: boolean };
  sizeBytes: number;
  timings: ResponseTimings;
  /** Final URL after redirects (secrets masked). */
  url: string;
  redirects: string[];
  tests: TestResult[];
  console: ConsoleEntry[];
  /** Variables that were referenced but not defined. */
  unresolved: string[];
  /** A script set or unset environment/collection/global variables. */
  variablesChanged: boolean;
}

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

export interface ConsoleEntry {
  level: 'log' | 'info' | 'warn' | 'error';
  message: string;
  at: number;
}

export interface HistorySummary {
  id: Id;
  method: HttpMethod;
  url: string;
  statusCode: number | null;
  durationMs: number | null;
  createdAt: number;
}

export interface HistoryEntry extends HistorySummary {
  /** The request as edited (variables unresolved). */
  request: HttpRequest;
  responseMeta: {
    sizeBytes?: number;
    headers?: { key: string; value: string }[];
    error?: { code: string; message: string };
  } | null;
}
