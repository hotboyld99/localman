import {
  HTTP_METHODS,
  type FormDataField,
  type HttpMethod,
  type HttpRequest,
  type KeyValue,
  type RawLanguage,
  type RequestAuth,
  type RequestBody,
  type RequestScripts,
  type Variable,
} from '@shared/types/domain';
import { parseQuery } from '@shared/utils/url-params';
import { WarningCollector, type ImportedCollection } from '../importers/types';
import type { PmAuth, PmBody, PmCollection, PmDescription, PmEvent, PmItem, PmKeyValue, PmRequest, PmUrl } from './types';

// `object` keeps the declared Postman type when narrowing; `isRecord` is for indexing unknown values.
const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRecord = (v: unknown): v is Record<string, unknown> => isObject(v);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
/** Array elements that are objects (exports sometimes contain nulls or strings). */
const objects = <T>(v: unknown): T[] => arr<T>(v).filter((x) => isObject(x));
const str = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function description(d: PmDescription | undefined): string {
  if (typeof d === 'string') return d;
  if (isObject(d)) return str(d.content);
  return '';
}

const AUTH_LABEL: Record<string, string> = {
  oauth1: 'OAuth 1.0 auth',
  oauth2: 'OAuth 2.0 auth',
  digest: 'Digest auth',
  hawk: 'Hawk auth',
  awsv4: 'AWS Signature auth',
  ntlm: 'NTLM auth',
  akamai: 'Akamai EdgeGrid auth',
  edgegrid: 'Akamai EdgeGrid auth',
  jwt: 'JWT Bearer auth',
  asap: 'ASAP auth',
};

/** Reads an auth parameter from v2.1 (`[{key, value}]`) or v2.0 (`{key: value}`) shapes. */
function authParam(auth: PmAuth, type: string, key: string): string {
  const params = auth[type];
  if (Array.isArray(params)) return str((params as PmKeyValue[]).find((p) => p?.key === key)?.value);
  if (isRecord(params)) return str(params[key]);
  return '';
}

/**
 * Missing auth means "inherit" for items, "none" for the collection.
 * Unsupported schemes fall back to inherit and are reported.
 */
export function parseAuth(auth: PmAuth | null | undefined, warn: WarningCollector, fallback: RequestAuth): RequestAuth {
  if (!isObject(auth) || typeof auth.type !== 'string') return fallback;
  switch (auth.type) {
    case 'noauth':
      return { type: 'none' };
    case 'bearer':
      return { type: 'bearer', token: authParam(auth, 'bearer', 'token') };
    case 'basic':
      return { type: 'basic', username: authParam(auth, 'basic', 'username'), password: authParam(auth, 'basic', 'password') };
    case 'apikey':
      return {
        type: 'apikey',
        key: authParam(auth, 'apikey', 'key'),
        value: authParam(auth, 'apikey', 'value'),
        addTo: authParam(auth, 'apikey', 'in') === 'query' ? 'query' : 'header',
      };
    default:
      warn.add(AUTH_LABEL[auth.type] ?? `${auth.type} auth`);
      return fallback;
  }
}

function kv(list: unknown, newId: () => string): KeyValue[] {
  return objects<PmKeyValue>(list)
    .map((p) => ({ id: newId(), key: str(p.key), value: str(p.value), description: description(p.description), enabled: !p.disabled }));
}

/** v2.0 allows headers as one "Key: value\n" string. */
function headers(h: PmRequest['header'], newId: () => string): KeyValue[] {
  if (typeof h !== 'string') return kv(h, newId);
  return h
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const disabled = line.startsWith('//');
      const clean = disabled ? line.slice(2).trim() : line;
      const i = clean.indexOf(':');
      return { id: newId(), key: (i < 0 ? clean : clean.slice(0, i)).trim(), value: i < 0 ? '' : clean.slice(i + 1).trim(), description: '', enabled: !disabled };
    });
}

function urlFromParts(u: PmUrl): string {
  const host = Array.isArray(u.host) ? u.host.join('.') : str(u.host);
  const path = Array.isArray(u.path) ? u.path.map(str).join('/') : str(u.path).replace(/^\//, '');
  const query = arr<PmKeyValue>(u.query)
    .filter((q) => isObject(q) && !q.disabled)
    .map((q) => (q.value === null || q.value === undefined ? str(q.key) : `${str(q.key)}=${str(q.value)}`))
    .join('&');
  return `${u.protocol ? `${u.protocol}://` : ''}${host}${u.port ? `:${u.port}` : ''}${path ? `/${path}` : ''}${query ? `?${query}` : ''}${u.hash ? `#${u.hash}` : ''}`;
}

/** URL (raw wins) and params (query list keeps disabled ones; otherwise parsed from the URL). */
function parseUrl(url: PmRequest['url'], warn: WarningCollector, newId: () => string): { url: string; params: KeyValue[] } {
  if (typeof url === 'string') return { url, params: parseQuery(url).map((p) => ({ id: newId(), ...p, description: '', enabled: true })) };
  if (!isObject(url)) return { url: '', params: [] };
  const u = url as PmUrl;
  if (arr(u.variable).length) warn.add('path variables (:name)');
  const raw = typeof u.raw === 'string' ? u.raw : urlFromParts(u);
  const params = Array.isArray(u.query) ? kv(u.query, newId) : parseQuery(raw).map((p) => ({ id: newId(), ...p, description: '', enabled: true }));
  return { url: raw, params };
}

const RAW_LANGUAGES: RawLanguage[] = ['json', 'text', 'xml', 'html', 'javascript'];

function parseBody(body: PmBody | null | undefined, hdrs: KeyValue[], warn: WarningCollector, newId: () => string): RequestBody {
  if (!isObject(body) || body.disabled) return { type: 'none' };
  switch (body.mode) {
    case 'raw': {
      const lang = body.options?.raw?.language;
      const contentType = hdrs.find((h) => h.enabled && h.key.toLowerCase() === 'content-type')?.value.toLowerCase() ?? '';
      const language: RawLanguage = RAW_LANGUAGES.includes(lang as RawLanguage)
        ? (lang as RawLanguage)
        : contentType.includes('json')
          ? 'json'
          : contentType.includes('xml')
            ? 'xml'
            : 'text';
      return { type: 'raw', language, content: str(body.raw) };
    }
    case 'urlencoded':
      return { type: 'urlencoded', fields: kv(body.urlencoded, newId) };
    case 'formdata':
      return {
        type: 'form-data',
        fields: objects<NonNullable<PmBody['formdata']>[number]>(body.formdata)
          .map((f): FormDataField => {
            const isFile = f.type === 'file';
            const src = Array.isArray(f.src) ? f.src[0] : f.src;
            if (isFile && Array.isArray(f.src) && f.src.length > 1) warn.add('form-data fields with multiple files');
            return {
              id: newId(),
              key: str(f.key),
              value: isFile ? str(src) : str(f.value),
              description: description(f.description),
              enabled: !f.disabled,
              kind: isFile ? 'file' : 'text',
              ...(typeof f.contentType === 'string' && f.contentType ? { contentType: f.contentType } : {}),
            };
          }),
      };
    case 'file':
      return { type: 'binary', filePath: str(body.file?.src) };
    case 'graphql': {
      warn.add('GraphQL body (imported as raw JSON)');
      const g = body.graphql ?? {};
      const variables = typeof g.variables === 'string' ? (safeJson(g.variables) ?? {}) : (g.variables ?? {});
      return { type: 'raw', language: 'json', content: JSON.stringify({ query: g.query ?? '', variables }, null, 2) };
    }
    case undefined:
      return { type: 'none' };
    default:
      warn.add(`${body.mode} body`);
      return { type: 'none' };
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseScripts(events: PmEvent[] | undefined): RequestScripts {
  const out: RequestScripts = {};
  for (const e of arr<PmEvent>(events)) {
    if (!isObject(e) || e.disabled) continue;
    const exec = e.script?.exec;
    const code = Array.isArray(exec) ? exec.map(str).join('\n') : str(exec);
    if (!code.trim()) continue;
    if (e.listen === 'prerequest') out.preRequest = code;
    else if (e.listen === 'test') out.tests = code;
  }
  return out;
}

export function parseVariables(list: unknown, newId: () => string): Variable[] {
  return arr<PmKeyValue>(list)
    .filter((v) => isObject(v) && str(v.key).trim() !== '')
    .map((v) => ({
      id: newId(),
      key: str(v.key).trim(),
      value: str(v.value),
      enabled: !v.disabled && (v as { enabled?: boolean }).enabled !== false,
      isSecret: v.type === 'secret',
    }));
}

function parseMethod(m: unknown, warn: WarningCollector): HttpMethod {
  const upper = str(m).toUpperCase() || 'GET';
  if ((HTTP_METHODS as readonly string[]).includes(upper)) return upper as HttpMethod;
  warn.add(`HTTP method ${upper} (imported as GET)`);
  return 'GET';
}

export function parseRequest(item: PmItem, collectionId: string, folderId: string | null, sortOrder: number, warn: WarningCollector, newId: () => string): HttpRequest & { collectionId: string } {
  const req: PmRequest = typeof item.request === 'string' ? { url: item.request } : isObject(item.request) ? item.request : {};
  const hdrs = headers(req.header, newId);
  const { url, params } = parseUrl(req.url, warn, newId);
  if (arr(item.response).length) for (let i = 0; i < arr(item.response).length; i++) warn.add('example responses');
  if (req.proxy) warn.add('request proxy settings');
  if (req.certificate) warn.add('request certificates');
  if (item.protocolProfileBehavior) warn.add('protocol profile behavior settings');
  return {
    id: newId(),
    collectionId,
    folderId,
    name: str(item.name) || url || 'Untitled Request',
    method: parseMethod(req.method, warn),
    url,
    params,
    headers: hdrs,
    auth: parseAuth(req.auth, warn, { type: 'inherit' }),
    body: parseBody(req.body, hdrs, warn, newId),
    scripts: parseScripts(item.event),
    settings: {},
    description: description(req.description ?? item.description),
    sortOrder,
  };
}

export function isPostmanCollection(input: unknown): input is PmCollection {
  if (!isRecord(input) || !isRecord(input.info) || !Array.isArray(input.item)) return false;
  const schema = str(input.info.schema);
  return !schema || /getpostman\.com\/json\/collection\/v2\.[01]/.test(schema) || schema.includes('collection/v2');
}

export function postmanVersion(c: PmCollection): string {
  return /v2\.0/.test(str(c.info?.schema)) ? 'v2.0' : 'v2.1';
}

/**
 * Converts a Postman collection into the internal model. Walks the item tree iteratively
 * (deep exports would overflow recursion) and assigns fresh ids.
 */
export function parsePostmanCollection(c: PmCollection, warn = new WarningCollector(), newId: () => string = () => crypto.randomUUID()): ImportedCollection {
  const collectionId = newId();
  const result: ImportedCollection = {
    collection: {
      id: collectionId,
      name: str(c.info?.name) || 'Imported Collection',
      description: description(c.info?.description),
      auth: parseAuth(c.auth, warn, { type: 'none' }),
      scripts: parseScripts(c.event),
      variables: parseVariables(c.variable, newId),
    },
    folders: [],
    requests: [],
  };
  if (c.protocolProfileBehavior) warn.add('protocol profile behavior settings');

  const queue: { items: PmItem[]; folderId: string | null }[] = [{ items: arr<PmItem>(c.item), folderId: null }];
  while (queue.length) {
    const { items, folderId } = queue.shift() as (typeof queue)[number];
    items.forEach((item, sortOrder) => {
      if (!isObject(item)) return;
      if (Array.isArray(item.item)) {
        const id = newId();
        result.folders.push({
          id,
          parentFolderId: folderId,
          name: str(item.name) || 'Untitled Folder',
          description: description(item.description),
          auth: parseAuth(item.auth, warn, { type: 'inherit' }),
          scripts: parseScripts(item.event),
          sortOrder,
        });
        if (arr(item.variable).length) warn.add('folder variables');
        queue.push({ items: item.item, folderId: id });
      } else {
        result.requests.push(parseRequest(item, collectionId, folderId, sortOrder, warn, newId));
      }
    });
  }
  return result;
}
