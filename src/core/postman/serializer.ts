import type { HttpRequest, KeyValue, RequestAuth, RequestBody, RequestScripts, Variable } from '@shared/types/domain';
import type { CollectionBundle, EnvironmentBundle } from '../types/bundle';
import type { PmAuth, PmBody, PmCollection, PmEnvironment, PmEvent, PmItem, PmKeyValue, PmUrl } from './types';

export const SCHEMA_V21 = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/** Returns undefined for "inherit" so Postman inherits too; "none" becomes noauth. */
export function serializeAuth(auth: RequestAuth): PmAuth | undefined {
  const s = (key: string, value: string) => ({ key, value, type: 'string' });
  switch (auth.type) {
    case 'inherit':
      return undefined;
    case 'none':
      return { type: 'noauth' };
    case 'bearer':
      return { type: 'bearer', bearer: [s('token', auth.token)] };
    case 'basic':
      return { type: 'basic', basic: [s('username', auth.username), s('password', auth.password)] };
    case 'apikey':
      return { type: 'apikey', apikey: [s('key', auth.key), s('value', auth.value), s('in', auth.addTo)] };
  }
}

export function serializeScripts(scripts: RequestScripts): PmEvent[] | undefined {
  const events: PmEvent[] = [];
  const add = (listen: string, code: string | undefined) => {
    if (code?.trim()) events.push({ listen, script: { type: 'text/javascript', exec: code.split('\n') } });
  };
  add('prerequest', scripts.preRequest);
  add('test', scripts.tests);
  return events.length ? events : undefined;
}

function kv(list: KeyValue[]): PmKeyValue[] {
  return list.map((p) => ({
    key: p.key,
    value: p.value,
    ...(p.description ? { description: p.description } : {}),
    ...(p.enabled ? {} : { disabled: true }),
  }));
}

/**
 * Splits a raw URL into Postman's object form. Postman's UI reads `query` for the Params tab,
 * so disabled params (absent from the raw URL) are included from the params table.
 */
export function serializeUrl(raw: string, params: KeyValue[]): PmUrl {
  const url: PmUrl = { raw };
  let rest = raw;
  const hashAt = rest.indexOf('#');
  if (hashAt >= 0) {
    url.hash = rest.slice(hashAt + 1);
    rest = rest.slice(0, hashAt);
  }
  const qAt = rest.indexOf('?');
  if (qAt >= 0) rest = rest.slice(0, qAt);
  const scheme = /^([a-z][a-z\d+.-]*):\/\//i.exec(rest);
  if (scheme) {
    url.protocol = scheme[1];
    rest = rest.slice(scheme[0].length);
  }
  const slash = rest.indexOf('/');
  let hostPort = slash >= 0 ? rest.slice(0, slash) : rest;
  const path = slash >= 0 ? rest.slice(slash + 1) : '';
  const port = /:(\d+)$/.exec(hostPort);
  if (port) {
    url.port = port[1];
    hostPort = hostPort.slice(0, port.index);
  }
  // A host that is a single variable ("{{base_url}}") stays one segment, as Postman does.
  if (hostPort) url.host = hostPort.startsWith('{{') && hostPort.endsWith('}}') ? [hostPort] : hostPort.split('.');
  if (path) url.path = path.split('/');
  if (params.length) url.query = kv(params);
  return url;
}

function serializeBody(body: RequestBody): PmBody | undefined {
  switch (body.type) {
    case 'none':
      return undefined;
    case 'raw':
      return { mode: 'raw', raw: body.content, options: { raw: { language: body.language } } };
    case 'urlencoded':
      return { mode: 'urlencoded', urlencoded: kv(body.fields).map((f) => ({ ...f, type: 'text' })) };
    case 'form-data':
      return {
        mode: 'formdata',
        formdata: body.fields.map((f) => ({
          key: f.key,
          ...(f.kind === 'file' ? { src: f.value, type: 'file' } : { value: f.value, type: 'text' }),
          ...(f.contentType ? { contentType: f.contentType } : {}),
          ...(f.description ? { description: f.description } : {}),
          ...(f.enabled ? {} : { disabled: true }),
        })),
      };
    case 'binary':
      return { mode: 'file', file: { src: body.filePath } };
  }
}

export function serializeRequest(r: HttpRequest): PmItem {
  const auth = serializeAuth(r.auth);
  const body = serializeBody(r.body);
  const event = serializeScripts(r.scripts);
  return {
    name: r.name,
    ...(event ? { event } : {}),
    request: {
      method: r.method,
      header: kv(r.headers).map((h) => ({ ...h, type: 'text' })),
      ...(body ? { body } : {}),
      url: serializeUrl(r.url, r.params),
      ...(auth ? { auth } : {}),
      ...(r.description ? { description: r.description } : {}),
    },
    response: [],
  };
}

/**
 * The v2.1 collection schema only allows variable types string/boolean/any/number, so collection
 * variables lose the secret flag (their value is still blanked unless secrets are included).
 * Environment files support `type: "secret"`.
 */
export function serializeVariables(vars: Variable[], opts: { includeSecrets: boolean; secretType: boolean }): PmKeyValue[] {
  return vars.map((v) => ({
    key: v.key,
    value: v.isSecret && !opts.includeSecrets ? '' : v.value,
    type: v.isSecret && opts.secretType ? 'secret' : opts.secretType ? 'default' : 'string',
    ...(v.enabled ? {} : { disabled: true }),
  }));
}

/** Internal bundle → Postman Collection v2.1. Folders and requests interleave by sort order. */
export function serializeCollection(bundle: CollectionBundle, opts: { includeSecrets: boolean }): PmCollection {
  type Node = { sortOrder: number; item: PmItem };
  const children = new Map<string | null, Node[]>();
  const push = (parent: string | null, node: Node) => {
    const list = children.get(parent);
    if (list) list.push(node);
    else children.set(parent, [node]);
  };

  const folderItems = new Map<string, PmItem>();
  for (const f of bundle.folders) {
    const auth = serializeAuth(f.auth);
    const event = serializeScripts(f.scripts);
    const item: PmItem = {
      name: f.name,
      ...(f.description ? { description: f.description } : {}),
      item: [],
      ...(auth ? { auth } : {}),
      ...(event ? { event } : {}),
    };
    folderItems.set(f.id, item);
    push(f.parentFolderId, { sortOrder: f.sortOrder, item });
  }
  for (const r of bundle.requests) push(r.folderId, { sortOrder: r.sortOrder, item: serializeRequest(r) });

  const sorted = (parent: string | null) => (children.get(parent) ?? []).sort((a, b) => a.sortOrder - b.sortOrder).map((n) => n.item);
  for (const [id, item] of folderItems) item.item = sorted(id);

  const { collection } = bundle;
  const auth = serializeAuth(collection.auth);
  const event = serializeScripts(collection.scripts);
  const variable = serializeVariables(collection.variables, { includeSecrets: opts.includeSecrets, secretType: false });
  return {
    info: {
      _postman_id: collection.id,
      name: collection.name,
      ...(collection.description ? { description: collection.description } : {}),
      schema: SCHEMA_V21,
    },
    item: sorted(null),
    ...(auth ? { auth } : {}),
    ...(event ? { event } : {}),
    ...(variable.length ? { variable } : {}),
  };
}

export function serializeEnvironment(env: EnvironmentBundle, opts: { includeSecrets: boolean; exportedUsing: string }): PmEnvironment & Record<string, unknown> {
  return {
    id: crypto.randomUUID(),
    name: env.name,
    values: serializeVariables(env.variables, { includeSecrets: opts.includeSecrets, secretType: true }).map(({ disabled, ...v }) => ({ ...v, enabled: !disabled })),
    _postman_variable_scope: 'environment',
    _postman_exported_at: new Date().toISOString(),
    _postman_exported_using: opts.exportedUsing,
  };
}
