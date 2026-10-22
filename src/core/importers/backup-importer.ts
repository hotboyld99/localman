import type { FormDataField, HttpRequest, KeyValue, Variable } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../exporters/backup';
import type { CollectionBundle, EnvironmentBundle } from '../types/bundle';
import { analysisOf, type Importer, type ImportResult } from './types';

interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  includesSecrets?: boolean;
  collections?: CollectionBundle[];
  environments?: EnvironmentBundle[];
  globals?: Variable[];
  settings?: unknown;
}

const isBackup = (input: unknown): input is BackupFile =>
  typeof input === 'object' && input !== null && (input as BackupFile).format === BACKUP_FORMAT;

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]).filter((x) => typeof x === 'object' && x !== null) : []);
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const id = () => crypto.randomUUID();

function variables(list: unknown): Variable[] {
  return arr<Variable>(list)
    .filter((v) => str(v.key).trim())
    .map((v) => ({ id: id(), key: str(v.key).trim(), value: str(v.value), enabled: v.enabled !== false, isSecret: v.isSecret === true }));
}

function kv(list: unknown): KeyValue[] {
  return arr<KeyValue>(list).map((x) => ({ id: id(), key: str(x.key), value: str(x.value), description: str(x.description), enabled: x.enabled !== false }));
}

/** A request from an untrusted file: known fields only, defaults for anything missing. */
function request(r: Partial<HttpRequest>, collectionId: string, folderId: string | null): HttpRequest & { collectionId: string } {
  const base = newRequest();
  const body = r.body && typeof r.body === 'object' ? r.body : base.body;
  return {
    ...base,
    collectionId,
    folderId,
    name: str(r.name, 'Untitled Request'),
    method: (str(r.method, 'GET') as HttpRequest['method']) || 'GET',
    url: str(r.url),
    params: kv(r.params),
    headers: kv(r.headers),
    auth: r.auth && typeof r.auth === 'object' ? r.auth : base.auth,
    body:
      body.type === 'form-data'
        ? {
            type: 'form-data',
            fields: arr<FormDataField>(body.fields).map((f) => ({
              id: id(),
              key: str(f.key),
              value: str(f.value),
              description: str(f.description),
              enabled: f.enabled !== false,
              kind: f.kind === 'file' ? 'file' : 'text',
              ...(typeof f.contentType === 'string' ? { contentType: f.contentType } : {}),
            })),
          }
        : body.type === 'urlencoded'
          ? { type: 'urlencoded', fields: kv(body.fields) }
          : body,
    scripts: r.scripts && typeof r.scripts === 'object' ? r.scripts : {},
    settings: r.settings && typeof r.settings === 'object' ? r.settings : {},
    description: str(r.description),
    sortOrder: typeof r.sortOrder === 'number' ? r.sortOrder : 0,
  };
}

/** Fresh ids everywhere so a restore can be merged next to existing data. */
function collection(c: CollectionBundle): CollectionBundle {
  const cid = id();
  const folderIds = new Map(arr<CollectionBundle['folders'][number]>(c.folders).map((f) => [f.id, id()]));
  const folders = arr<CollectionBundle['folders'][number]>(c.folders).map((f) => ({
    id: folderIds.get(f.id) as string,
    parentFolderId: f.parentFolderId ? (folderIds.get(f.parentFolderId) ?? null) : null,
    name: str(f.name, 'Untitled Folder'),
    description: str(f.description),
    auth: f.auth ?? { type: 'inherit' },
    scripts: f.scripts ?? {},
    sortOrder: typeof f.sortOrder === 'number' ? f.sortOrder : 0,
  }));
  // Parents before children for foreign keys; folders whose parent is missing are dropped.
  const ordered: typeof folders = [];
  const placed = new Set<string | null>([null]);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const f of folders) {
      if (placed.has(f.id) || !placed.has(f.parentFolderId)) continue;
      ordered.push(f);
      placed.add(f.id);
      progressed = true;
    }
  }
  const info = c.collection ?? ({} as CollectionBundle['collection']);
  return {
    collection: {
      id: cid,
      name: str(info.name, 'Restored Collection'),
      description: str(info.description),
      auth: info.auth ?? { type: 'none' },
      scripts: info.scripts ?? {},
      variables: variables(info.variables),
    },
    folders: ordered,
    // Requests of dropped folders fall back to the collection root.
    requests: arr<HttpRequest>(c.requests).map((r) => {
      const folderId = r.folderId ? (folderIds.get(r.folderId) ?? null) : null;
      return { ...request(r, cid, folderId && placed.has(folderId) ? folderId : null), id: id() };
    }),
  };
}

function run(input: unknown): ImportResult {
  if (!isBackup(input)) throw new Error('Not a Localman backup');
  if (input.version > BACKUP_VERSION) throw Object.assign(new Error('This backup was made by a newer version of Localman.'), { code: 'VALIDATION_ERROR' });
  return {
    collections: arr<CollectionBundle>(input.collections).map(collection),
    environments: arr<EnvironmentBundle>(input.environments).map((e) => ({ name: str(e.name, 'Restored Environment'), variables: variables(e.variables), isActive: e.isActive === true })),
    globals: variables(input.globals),
    settings: input.settings ?? undefined,
    warnings: input.includesSecrets ? [] : ['Secret values were not included in this backup; they will be empty.'],
  };
}

// analyze() and import() share one conversion of the same parsed object.
const cache = new WeakMap<object, ImportResult>();
const memo = (input: unknown): ImportResult => {
  const hit = typeof input === 'object' && input ? cache.get(input) : undefined;
  if (hit) return hit;
  const r = run(input);
  cache.set(input as object, r);
  return r;
};

export const backupImporter: Importer = {
  id: 'localman-backup',
  name: 'Localman Backup',
  canImport: isBackup,
  analyze: (input) => {
    const r = memo(input);
    return { ...analysisOf('Localman Backup', r), variables: analysisOf('', r).variables + (r.globals?.length ?? 0) };
  },
  import: async (input) => memo(input),
};
