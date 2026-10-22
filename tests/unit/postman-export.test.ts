import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv-draft-04';
import { describe, expect, it } from 'vitest';
import { postmanCollectionExporter, postmanEnvironmentExporter } from '@core/exporters/postman-exporters';
import { postmanCollectionImporter } from '@core/importers/postman-collection-importer';
import { postmanEnvironmentImporter } from '@core/importers/postman-environment-importer';
import { serializeUrl } from '@core/postman/serializer';
import type { CollectionBundle } from '@core/types/bundle';
import type { KeyValue } from '@shared/types/domain';

const dir = join(__dirname, '../fixtures/postman');
const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const validate = new Ajv({ strict: false, validateFormats: false }).compile(read('schema/collection-v2.1.json') as object);
const opts = { includeSecrets: true, exportedUsing: 'Localman/test' };

async function importBundle(input: unknown): Promise<CollectionBundle> {
  return (await postmanCollectionImporter.import(input)).collections[0]!;
}

/** Id-free view of a bundle: tree by names, everything Save/Send cares about. */
function semantics(b: CollectionBundle) {
  const folders = new Map(b.folders.map((f) => [f.id, f]));
  const path = (id: string | null): string => {
    const f = id ? folders.get(id) : undefined;
    return f ? `${path(f.parentFolderId)}/${f.name}` : '';
  };
  const kv = (l: KeyValue[]) => l.map((x) => [x.key, x.value, x.description ?? '', x.enabled]);
  const children = (parent: string | null) =>
    [...b.folders.filter((f) => f.parentFolderId === parent), ...b.requests.filter((r) => r.folderId === parent)]
      .sort((x, y) => x.sortOrder - y.sortOrder)
      .map((n) => n.name);
  return {
    // Collection variables cannot carry the secret flag in v2.1 (see serializeVariables).
    collection: { ...b.collection, id: undefined, variables: b.collection.variables.map((v) => [v.key, v.value, v.enabled]) },
    root: children(null),
    folders: b.folders
      .map((f) => ({ path: path(f.id), description: f.description, auth: f.auth, scripts: f.scripts, children: children(f.id) }))
      .sort((x, y) => x.path.localeCompare(y.path)),
    requests: b.requests
      .map((r) => ({
        path: `${path(r.folderId)}/${r.name}`,
        method: r.method,
        url: r.url,
        params: kv(r.params),
        headers: kv(r.headers),
        auth: r.auth,
        body: r.body.type === 'form-data' || r.body.type === 'urlencoded' ? { ...r.body, fields: r.body.fields.map((f) => ({ ...f, id: undefined })) } : r.body,
        scripts: r.scripts,
        description: r.description,
      }))
      .sort((x, y) => x.path.localeCompare(y.path)),
  };
}

const FIXTURES = ['simple.json', 'nested-folders.json', 'auth.json', 'variables.json', 'form-data.json', 'scripts.json', 'legacy-v2.0.json'];

describe('Postman export', () => {
  it.each(FIXTURES)('%s: export is valid v2.1 and re-imports to the same semantics', async (name) => {
    const first = await importBundle(read(name));
    const json = JSON.parse(String(await postmanCollectionExporter.export({ collections: [first], environments: [] }, opts)));
    expect(validate(json), JSON.stringify(validate.errors?.slice(0, 3))).toBe(true);
    expect(json.info.schema).toBe('https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
    const second = await importBundle(json);
    expect(semantics(second)).toEqual(semantics(first));
  });

  it('our own fixtures in v2.1 also pass the official schema', () => {
    // variables.json and legacy-v2.0.json deliberately contain off-spec values to test parser tolerance.
    for (const name of ['simple.json', 'nested-folders.json', 'auth.json', 'form-data.json', 'scripts.json']) {
      expect(validate(read(name)), name).toBe(true);
    }
  });

  it('blanks secret values unless asked to include them', async () => {
    const bundle = await importBundle(read('variables.json'));
    const without = JSON.parse(String(await postmanCollectionExporter.export({ collections: [bundle], environments: [] }, { ...opts, includeSecrets: false })));
    expect(without.variable.find((v: { key: string }) => v.key === 'secret_key')).toEqual({ key: 'secret_key', value: '', type: 'string' });
    const withSecrets = JSON.parse(String(await postmanCollectionExporter.export({ collections: [bundle], environments: [] }, opts)));
    expect(withSecrets.variable.find((v: { key: string }) => v.key === 'secret_key').value).toBe('s3cr3t');
    expect(postmanCollectionExporter.fileName({ collections: [bundle], environments: [] })).toBe('Variables API.postman_collection.json');
  });

  it('splits URLs into Postman object form', () => {
    expect(serializeUrl('https://api.example.com:8443/v1/users/{{id}}?page=1#top', [{ id: '1', key: 'page', value: '1', enabled: true }])).toEqual({
      raw: 'https://api.example.com:8443/v1/users/{{id}}?page=1#top',
      protocol: 'https',
      host: ['api', 'example', 'com'],
      port: '8443',
      path: ['v1', 'users', '{{id}}'],
      query: [{ key: 'page', value: '1' }],
      hash: 'top',
    });
    expect(serializeUrl('{{base_url}}/users', [])).toEqual({ raw: '{{base_url}}/users', host: ['{{base_url}}'], path: ['users'] });
  });

  it('round-trips a Postman environment', async () => {
    const env = (await postmanEnvironmentImporter.import(read('environment.json'))).environments[0]!;
    const json = JSON.parse(String(await postmanEnvironmentExporter.export({ collections: [], environments: [env] }, opts)));
    expect(json).toMatchObject({ name: 'Development', _postman_variable_scope: 'environment', _postman_exported_using: 'Localman/test' });
    expect(json.values).toEqual([
      { key: 'base_url', value: 'https://api.dev.com', type: 'default', enabled: true },
      { key: 'token', value: 'abc123', type: 'secret', enabled: true },
      { key: 'off', value: 'x', type: 'default', enabled: false },
    ]);
    const again = (await postmanEnvironmentImporter.import(json)).environments[0]!;
    expect(again.variables.map((v) => [v.key, v.value, v.enabled, v.isSecret])).toEqual(env.variables.map((v) => [v.key, v.value, v.enabled, v.isSecret]));
    expect(postmanEnvironmentExporter.fileName({ collections: [], environments: [env] })).toBe('Development.postman_environment.json');
  });
});
