import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newRequest } from '@shared/utils/new-request';
import { openDatabase, type Database } from '../../src/main/database/connection';
import { createCipher } from '../../src/main/security/secrets';
import { EnvironmentService } from '../../src/main/services/environment-service';
import { HistoryService } from '../../src/main/services/history-service';
import { CodegenService } from '../../src/main/services/codegen-service';
import { HttpService } from '../../src/main/services/http-service';
import { SettingsService } from '../../src/main/services/settings-service';
import { TempFiles } from '../../src/main/services/temp-files';
import { WorkspaceService } from '../../src/main/services/workspace-service';

const fakeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from(s, 'utf8').reverse(),
  decryptString: (b: Buffer) => Buffer.from(b).reverse().toString('utf8'),
};

let server: Server;
let port: number;
let database: Database;
let ws: WorkspaceService;
let env: EnvironmentService;
let history: HistoryService;
let http: HttpService;
let settings: SettingsService;

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ url: req.url, auth: req.headers.authorization ?? null, token: 'tok-from-server', requestId: req.headers['x-request-id'] ?? null }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

beforeEach(() => {
  database = openDatabase(':memory:');
  ws = new WorkspaceService(database);
  env = new EnvironmentService(database, createCipher(fakeStorage));
  settings = new SettingsService(database);
  history = new HistoryService(database, settings);
  const temp = new TempFiles(mkdtempSync(join(tmpdir(), 'localman-svc-')));
  http = new HttpService({ workspace: ws, environments: env, history, temp, settings, userAgent: 'Localman/test' });
});
afterEach(() => database.close());

describe('EnvironmentService', () => {
  it('encrypts secret values at rest and decrypts on read', async () => {
    const id = await env.create('Dev');
    await env.update(id, {
      variables: [
        { id: '1', key: 'token', value: 'super-secret', enabled: true, isSecret: true },
        { id: '2', key: 'base_url', value: 'http://x', enabled: true, isSecret: false },
        { id: '3', key: '  ', value: 'dropped', enabled: true, isSecret: false },
      ],
    });
    const stored = database.raw.prepare('SELECT key, value FROM environment_variables ORDER BY sort_order').all();
    expect(stored).toEqual([
      { key: 'token', value: expect.stringMatching(/^enc:v1:/) },
      { key: 'base_url', value: 'http://x' },
    ]);
    expect((await env.list())[0]?.variables.map((v) => v.value)).toEqual(['super-secret', 'http://x']);
  });

  it('builds scopes from the active environment, collection and globals', async () => {
    const c = await ws.createCollection('C');
    const dev = await env.create('Dev');
    await env.update(dev, { variables: [{ id: '1', key: 'host', value: 'dev', enabled: true, isSecret: false }] });
    await env.saveCollectionVariables(c, [{ id: '2', key: 'v', value: '2', enabled: true, isSecret: false }]);
    await env.saveGlobals([
      { id: '3', key: 'g', value: 'global', enabled: true, isSecret: false },
      { id: '4', key: 'off', value: 'x', enabled: false, isSecret: false },
    ]);
    expect((await env.scopesFor(c)).scopes.environment).toEqual({});
    await env.setActive(dev);
    expect((await env.scopesFor(c)).scopes).toEqual({ environment: { host: 'dev' }, collection: { v: '2' }, global: { g: 'global' } });
    await env.duplicate(dev);
    expect((await env.list()).map((e) => [e.name, e.isActive])).toEqual([
      ['Dev', true],
      ['Dev Copy', false],
    ]);
  });
});

describe('HttpService', () => {
  it('resolves variables and inherited auth, records redacted history', async () => {
    const c = await ws.createCollection('API');
    database.raw
      .prepare('UPDATE collections SET auth_config = ? WHERE id = ?')
      .run(JSON.stringify({ type: 'bearer', token: '{{token}}' }), c);
    const f = await ws.createFolder({ collectionId: c, parentFolderId: null, name: 'Users' });
    const dev = await env.create('Dev');
    await env.update(dev, {
      variables: [
        { id: '1', key: 'base_url', value: `http://127.0.0.1:${port}`, enabled: true, isSecret: false },
        { id: '2', key: 'token', value: 'tok_1234567890', enabled: true, isSecret: true },
      ],
    });
    await env.setActive(dev);
    const req = await ws.createRequest({ collectionId: c, folderId: f, request: { url: '{{base_url}}/users?key={{token}}&p={{missing}}' } });

    const res = await http.send(req, 'send-1');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body.kind === 'text' ? res.body.text : '')).toMatchObject({
      url: '/users?key=tok_1234567890&p={{missing}}',
      auth: 'Bearer tok_1234567890',
    });
    expect(res.unresolved).toEqual(['missing']);
    expect(JSON.stringify(res.console)).not.toContain('tok_1234567890');
    expect(res.url).not.toContain('tok_1234567890');

    const [entry] = history.list({});
    expect(entry).toMatchObject({ method: 'GET', statusCode: 200 });
    expect(entry?.url).not.toContain('tok_1234567890');
    expect(history.get(entry!.id).request.url).toBe('{{base_url}}/users?key={{token}}&p={{missing}}');
  });

  it('reports failures with a friendly error and still records history', async () => {
    await expect(http.send(newRequest({ url: 'http://127.0.0.1:1/' }), 's')).rejects.toMatchObject({ code: 'CONNECTION_REFUSED' });
    await expect(http.send(newRequest({ url: '{{nope}}/users' }), 's')).rejects.toMatchObject({
      code: 'VARIABLE_ERROR',
      message: 'Undefined variable in URL: {{nope}}',
    });
    expect(history.list({}).map((h) => h.statusCode)).toEqual([null, null]);
  });
});

describe('HistoryService', () => {
  const entry = (method: 'GET' | 'POST', url: string, createdAt: number) => ({
    id: crypto.randomUUID(),
    method,
    url,
    statusCode: 200,
    durationMs: 5,
    request: newRequest({ method, url }),
    responseMeta: null,
    createdAt,
  });

  it('searches, filters by method, and prunes to the limit', async () => {
    await history.record(entry('GET', 'https://a.dev/users', 1));
    await history.record(entry('POST', 'https://a.dev/login', 2));
    await history.record(entry('GET', 'https://b.dev/100%_off', 3));
    expect(history.list({ search: 'a.dev' }).map((h) => h.url)).toEqual(['https://a.dev/login', 'https://a.dev/users']);
    expect(history.list({ methods: ['POST'] })).toHaveLength(1);
    expect(history.list({ search: '100%_' })).toHaveLength(1);

    await settings.update({ historyLimit: 100 });
    for (let i = 0; i < 100; i++) await history.record(entry('GET', `https://filler/${i}`, 3 + i / 1000));
    expect(history.list({ limit: 1000 })).toHaveLength(100);
    await settings.update({ historyLimit: 500 });
    await history.record(entry('GET', 'https://c.dev', 4));
    expect(history.list({ limit: 2 }).map((h) => h.url)).toEqual(['https://c.dev', 'https://filler/99']);
    history.clear();
    expect(history.list({})).toEqual([]);
  });
});

describe('CodegenService', () => {
  it('applies inherited auth and resolves variables only when asked', async () => {
    const codegen = new CodegenService({ workspace: ws, environments: env });
    const c = await ws.createCollection('API');
    ws.setContainerAuth({ kind: 'collection', id: c }, { type: 'bearer', token: '{{token}}' });
    await env.saveCollectionVariables(c, [
      { id: '1', key: 'base_url', value: 'https://api.example.com', enabled: true, isSecret: false },
      { id: '2', key: 'token', value: 'abc', enabled: true, isSecret: true },
    ]);
    const req = await ws.createRequest({ collectionId: c, folderId: null, request: { url: '{{base_url}}/users' } });
    expect(await codegen.generate(req, 'curl', { resolveVariables: false })).toBe(
      "curl --url '{{base_url}}/users' \\\n  --header 'Authorization: Bearer {{token}}'",
    );
    expect(await codegen.generate(req, 'curl', { resolveVariables: true })).toBe(
      "curl --url 'https://api.example.com/users' \\\n  --header 'Authorization: Bearer abc'",
    );
    expect(codegen.languages()).toHaveLength(19);
    expect(codegen.languages()[0]).toEqual({ id: 'curl', name: 'cURL', language: 'shell' });
    await expect(codegen.generate(req, 'cobol', { resolveVariables: false })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('SettingsService', () => {
  it('merges defaults, ignores invalid values and notifies listeners', async () => {
    expect(await settings.get()).toMatchObject({ theme: 'dark', requestTimeoutMs: 30_000, historyLimit: 500, autoSave: true });
    const seen: string[] = [];
    settings.onChange((s) => seen.push(s.logLevel));
    const next = await settings.update({ theme: 'light', requestTimeoutMs: 5, historyLimit: 42, logLevel: 'debug', bogus: 1 });
    expect(next).toMatchObject({ theme: 'light', requestTimeoutMs: 30_000, historyLimit: 500, logLevel: 'debug' });
    expect(seen).toEqual(['debug']);
    expect(await new SettingsService(database).get()).toMatchObject({ theme: 'light', logLevel: 'debug' });
    await settings.update({ historyLimit: null });
    expect((await settings.get()).historyLimit).toBeNull();
  });

  it('applies global request defaults, overridable per request', async () => {
    await settings.update({ requestTimeoutMs: 1000 });
    const slow = createServer((_req, res) => setTimeout(() => res.end('late'), 1500));
    await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/`;
    try {
      await expect(http.send(newRequest({ url }), 'a')).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
      await expect(http.send(newRequest({ url, settings: { timeoutMs: 3000 } }), 'b')).resolves.toMatchObject({ status: 200 });
    } finally {
      await new Promise<void>((r) => slow.close(() => r()));
    }
  });
});

describe('scripts in the send flow', () => {
  async function setup() {
    const c = await ws.createCollection('API');
    ws.setContainerScripts({ kind: 'collection', id: c }, { preRequest: 'pm.variables.set("from_collection", "yes");' });
    const dev = await env.create('Dev');
    await env.update(dev, { variables: [{ id: '1', key: 'base_url', value: `http://127.0.0.1:${port}`, enabled: true, isSecret: false }] });
    await env.setActive(dev);
    return { c, dev };
  }

  it('pre-request sets variables used by the request; post-response tests and stores values', async () => {
    const { c } = await setup();
    const req = await ws.createRequest({
      collectionId: c,
      folderId: null,
      request: {
        url: '{{base_url}}/users/{{user_id}}?c={{from_collection}}',
        scripts: {
          preRequest: 'pm.environment.set("user_id", "42"); pm.request.headers.upsert({ key: "X-Request-Id", value: crypto.randomUUID() });',
          tests: `
            pm.test("Status code is 200", () => pm.response.to.have.status(200));
            const json = pm.response.json();
            pm.test("Header from script arrived", () => pm.expect(json.requestId).to.match(/^[0-9a-f-]{36}$/));
            pm.environment.set("token", json.token);
            console.log("saved token", json.token);
          `,
        },
      },
    });

    const res = await http.send(req, 's1');
    expect(JSON.parse(res.body.kind === 'text' ? res.body.text : '').url).toBe('/users/42?c=yes');
    expect(res.tests).toEqual([
      { name: 'Status code is 200', passed: true },
      { name: 'Header from script arrived', passed: true },
    ]);
    expect(res.variablesChanged).toBe(true);
    const vars = (await env.list())[0]!.variables;
    expect(vars.map((v) => [v.key, v.value])).toEqual([
      ['base_url', `http://127.0.0.1:${port}`],
      ['user_id', '42'],
      ['token', 'tok-from-server'],
    ]);
    expect(res.console.map((l) => l.message)).toContain('saved token tok-from-server');
  });

  it('a failing pre-request script stops the request with SCRIPT_ERROR', async () => {
    const { c } = await setup();
    const req = await ws.createRequest({
      collectionId: c,
      folderId: null,
      request: { url: '{{base_url}}/x', scripts: { preRequest: 'console.log("step 1");\nnotAFunction();' } },
    });
    await expect(http.send(req, 's2')).rejects.toMatchObject({
      code: 'SCRIPT_ERROR',
      message: expect.stringContaining('Pre-request script failed'),
      details: expect.stringContaining('step 1'),
    });
    expect(history.list({})).toEqual([]);
  });

  it('a failing post-response script becomes a failed test; the response is still returned', async () => {
    const { c } = await setup();
    const req = await ws.createRequest({ collectionId: c, folderId: null, request: { url: '{{base_url}}/x', scripts: { tests: 'pm.test("ok", () => {});\nthrow new Error("broken");' } } });
    const res = await http.send(req, 's3');
    expect(res.status).toBe(200);
    expect(res.tests).toEqual([
      { name: 'ok', passed: true },
      { name: 'Post-response script (Request), line 2', passed: false, error: 'Error: broken' },
    ]);
    expect(res.variablesChanged).toBe(false);
  });

  it('keeps secret values out of script console output', async () => {
    const { c, dev } = await setup();
    await env.update(dev, {
      variables: [
        { id: '1', key: 'base_url', value: `http://127.0.0.1:${port}`, enabled: true, isSecret: false },
        { id: '2', key: 'api_key', value: 'sk_live_abcdef123456', enabled: true, isSecret: true },
      ],
    });
    const req = await ws.createRequest({ collectionId: c, folderId: null, request: { url: '{{base_url}}/x', scripts: { preRequest: 'console.log(pm.environment.get("api_key"));' } } });
    const res = await http.send(req, 's4');
    expect(res.console[0]?.message).toBe('sk_l********3456');
  });
});
