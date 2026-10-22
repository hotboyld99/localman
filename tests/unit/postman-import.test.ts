import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { postmanCollectionImporter } from '@core/importers/postman-collection-importer';
import { postmanEnvironmentImporter } from '@core/importers/postman-environment-importer';
import { detectImporter } from '@core/importers/registry';
import type { ImportedCollection } from '@core/importers/types';

const fixture = (name: string): unknown => JSON.parse(readFileSync(join(__dirname, '../fixtures/postman', name), 'utf8'));
const importOne = async (name: string): Promise<{ c: ImportedCollection; warnings: string[] }> => {
  const r = await postmanCollectionImporter.import(fixture(name));
  return { c: r.collections[0]!, warnings: r.warnings };
};
const req = (c: ImportedCollection, name: string) => c.requests.find((r) => r.name === name)!;
const folder = (c: ImportedCollection, name: string) => c.folders.find((f) => f.name === name)!;

describe('Postman collection import', () => {
  it('imports a simple v2.1 collection', async () => {
    const { c, warnings } = await importOne('simple.json');
    expect(c.collection).toMatchObject({ name: 'Simple API', description: 'A simple collection', auth: { type: 'none' } });
    const list = req(c, 'List users');
    expect(list).toMatchObject({ method: 'GET', url: 'https://api.example.com/users?page=1&limit=20', auth: { type: 'inherit' }, body: { type: 'none' } });
    expect(list.params.map((p) => [p.key, p.value, p.enabled])).toEqual([
      ['page', '1', true],
      ['limit', '20', true],
      ['debug', 'true', false],
    ]);
    expect(list.headers.map((h) => [h.key, h.value])).toEqual([['Accept', 'application/json']]);
    expect(req(c, 'Create user')).toMatchObject({
      method: 'POST',
      description: 'Creates a user',
      body: { type: 'raw', language: 'json', content: '{\n  "name": "John"\n}' },
    });
    expect(c.requests.map((r) => r.sortOrder)).toEqual([0, 1]);
    expect(warnings).toEqual([]);
  });

  it('keeps nested folder structure and order', async () => {
    const { c } = await importOne('nested-folders.json');
    const auth = folder(c, 'Auth');
    const tokens = folder(c, 'Tokens');
    const deep = folder(c, 'Deep');
    expect(auth).toMatchObject({ parentFolderId: null, description: 'Authentication endpoints', sortOrder: 0 });
    expect(tokens.parentFolderId).toBe(auth.id);
    expect(deep.parentFolderId).toBe(tokens.id);
    expect(folder(c, 'Empty folder')).toMatchObject({ parentFolderId: null, sortOrder: 1 });
    expect(req(c, 'Revoke')).toMatchObject({ folderId: deep.id, method: 'DELETE' });
    expect(req(c, 'Health')).toMatchObject({ folderId: null, method: 'GET', url: '{{base_url}}/health', sortOrder: 2 });
    expect(c.requests.filter((r) => r.folderId === auth.id).map((r) => [r.name, r.sortOrder])).toEqual([
      ['Login', 0],
      ['Logout', 2],
    ]);
    // Parents come before children so inserts satisfy foreign keys.
    const seen = new Set<string>();
    for (const f of c.folders) {
      if (f.parentFolderId) expect(seen.has(f.parentFolderId)).toBe(true);
      seen.add(f.id);
    }
  });

  it('maps auth at collection, folder and request level', async () => {
    const { c, warnings } = await importOne('auth.json');
    expect(c.collection.auth).toEqual({ type: 'bearer', token: '{{token}}' });
    expect(folder(c, 'Basic folder').auth).toEqual({ type: 'basic', username: 'admin', password: '{{password}}' });
    expect(req(c, 'Inherits basic').auth).toEqual({ type: 'inherit' });
    expect(req(c, 'API key in query').auth).toEqual({ type: 'apikey', key: 'api_key', value: '{{api_key}}', addTo: 'query' });
    expect(req(c, 'API key in header').auth).toEqual({ type: 'apikey', key: 'X-API-Key', value: 'abc', addTo: 'header' });
    expect(req(c, 'No auth').auth).toEqual({ type: 'none' });
    expect(req(c, 'OAuth2').auth).toEqual({ type: 'inherit' });
    expect(warnings).toEqual(['Unsupported Postman feature: OAuth 2.0 auth']);
  });

  it('imports collection variables', async () => {
    const { c } = await importOne('variables.json');
    expect(c.collection.variables.map((v) => [v.key, v.value, v.enabled, v.isSecret])).toEqual([
      ['base_url', 'https://api.example.com', true, false],
      ['version', 'v1', true, false],
      ['secret_key', 's3cr3t', true, true],
      ['old', 'x', false, false],
      ['count', '42', true, false],
    ]);
  });

  it('imports form-data, urlencoded and binary bodies', async () => {
    const { c, warnings } = await importOne('form-data.json');
    const upload = req(c, 'Upload avatar').body;
    expect(upload.type === 'form-data' && upload.fields.map((f) => [f.key, f.kind, f.value, f.enabled])).toEqual([
      ['name', 'text', 'John', true],
      ['avatar', 'file', '/Users/user/avatar.png', true],
      ['skip', 'text', 'x', false],
      ['docs', 'file', '/a.pdf', true],
    ]);
    const login = req(c, 'Login form').body;
    expect(login.type === 'urlencoded' && login.fields.map((f) => [f.key, f.enabled])).toEqual([
      ['username', true],
      ['password', true],
      ['remember', false],
    ]);
    expect(req(c, 'Upload binary').body).toEqual({ type: 'binary', filePath: '/tmp/data.bin' });
    expect(warnings).toEqual(['Unsupported Postman feature: form-data fields with multiple files']);
  });

  it('imports scripts at every level', async () => {
    const { c, warnings } = await importOne('scripts.json');
    expect(c.collection.scripts.preRequest).toContain('pm.environment.set');
    expect(folder(c, 'Folder').scripts.tests).toContain('pm.test("folder"');
    expect(req(c, 'With tests').scripts).toEqual({
      preRequest: "console.log('pre');\npm.variables.set('a', 1);",
      tests: 'pm.test("Status code is 200", function () {\n    pm.response.to.have.status(200);\n});',
    });
    expect(warnings).toEqual([]);
  });

  it('handles v2.0 shapes and reports unsupported features without crashing', async () => {
    const { c, warnings } = await importOne('legacy-v2.0.json');
    expect(postmanCollectionImporter.analyze(fixture('legacy-v2.0.json')).format).toBe('Postman Collection v2.0');
    expect(c.collection.auth).toEqual({ type: 'basic', username: 'u', password: 'p' });
    const legacy = req(c, 'String url and headers');
    expect(legacy).toMatchObject({ method: 'GET', url: 'https://example.com/a?x=1' });
    expect(legacy.params.map((p) => [p.key, p.value])).toEqual([['x', '1']]);
    expect(legacy.headers.map((h) => [h.key, h.value, h.enabled])).toEqual([
      ['Accept', 'application/json', true],
      ['X-Off', '1', false],
      ['X-Trace', 'abc', true],
    ]);
    const bearer = req(c, 'Bearer v2.0');
    expect(bearer.auth).toEqual({ type: 'bearer', token: 't0k' });
    expect(bearer.body).toMatchObject({ type: 'raw', language: 'json' });
    expect(JSON.parse(bearer.body.type === 'raw' ? bearer.body.content : '')).toEqual({ query: '{ me { id } }', variables: { a: 1 } });
    expect(req(c, 'Weird')).toMatchObject({ method: 'GET', url: 'https://example.com/users/:id?q=v' });
    expect(req(c, 'No request at all')).toMatchObject({ method: 'GET', url: '' });
    expect(warnings).toEqual([
      'Unsupported Postman feature: example responses (2)',
      'Unsupported Postman feature: GraphQL body (imported as raw JSON)',
      'Unsupported Postman feature: path variables (:name)',
      'Unsupported Postman feature: request proxy settings',
      'Unsupported Postman feature: protocol profile behavior settings',
      'Unsupported Postman feature: HTTP method PROPFIND (imported as GET)',
    ]);
  });

  it('counts items in the analysis', () => {
    expect(postmanCollectionImporter.analyze(fixture('nested-folders.json'))).toMatchObject({
      format: 'Postman Collection v2.1',
      names: ['Nested'],
      collections: 1,
      folders: 4,
      requests: 5,
      variables: 0,
    });
  });

  it('survives malformed values anywhere', async () => {
    const junk = {
      info: { name: 42, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      variable: 'nope',
      auth: { type: 'bearer', bearer: 'oops' },
      item: [
        { name: 'x', request: { method: null, url: { host: 'a.dev', path: 'p', query: [null, { key: 'k' }] }, header: [null, 5], body: { mode: 'raw', raw: { a: 1 } }, auth: [] } },
        { item: 'not-an-array' },
        { item: [{ request: 7 }] },
      ],
    };
    const r = await postmanCollectionImporter.import(junk);
    expect(r.collections[0]?.requests.length).toBeGreaterThan(0);
    expect(r.collections[0]?.requests[0]).toMatchObject({ url: 'a.dev/p?k', body: { content: '{"a":1}' } });
  });

  it('imports a large collection quickly', async () => {
    const items = Array.from({ length: 50 }, (_, f) => ({
      name: `Folder ${f}`,
      item: Array.from({ length: 200 }, (_, i) => ({
        name: `Request ${f}-${i}`,
        request: { method: 'POST', url: `{{base_url}}/r/${i}?a=${i}`, header: [{ key: 'X-I', value: String(i) }], body: { mode: 'raw', raw: '{"x":1}' } },
      })),
    }));
    const big = { info: { name: 'Large', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: items };
    const t = performance.now();
    const r = await postmanCollectionImporter.import(JSON.parse(JSON.stringify(big)));
    expect(r.collections[0]?.requests).toHaveLength(10_000);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('Postman environment import and detection', () => {
  it('imports an environment with secret and disabled values', async () => {
    const r = await postmanEnvironmentImporter.import(fixture('environment.json'));
    expect(r.environments).toEqual([
      {
        name: 'Development',
        variables: [
          expect.objectContaining({ key: 'base_url', value: 'https://api.dev.com', enabled: true, isSecret: false }),
          expect.objectContaining({ key: 'token', value: 'abc123', enabled: true, isSecret: true }),
          expect.objectContaining({ key: 'off', enabled: false }),
        ],
      },
    ]);
  });

  it('detects the format or explains why not', () => {
    expect(detectImporter(fixture('simple.json')).id).toBe('postman-collection');
    expect(detectImporter(fixture('environment.json')).id).toBe('postman-environment');
    expect(() => detectImporter({ requests: [], order: [] })).toThrow(/v1 is not supported/);
    expect(() => detectImporter({ openapi: '3.0.0' })).toThrow(/OpenAPI/);
    expect(() => detectImporter([1, 2])).toThrow(/Unrecognized/);
  });
});
