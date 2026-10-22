import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runScript, type ScriptInput } from '@core/scripts/sandbox';
import { DYNAMIC_VARIABLES } from '@core/variables/dynamic-variables';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function input(code: string, over: Partial<ScriptInput> = {}): ScriptInput {
  return {
    phase: 'prerequest',
    code,
    label: 'Pre-request script',
    variables: { local: {}, environment: { base_url: 'https://api.dev', token: 'old' }, collection: { version: 'v1' }, global: { g: 'global' } },
    hasEnvironment: true,
    environmentName: 'Dev',
    request: { method: 'POST', url: '{{base_url}}/users', headers: [{ key: 'Accept', value: '*/*' }], body: '{"a":1}' },
    info: { requestName: 'Create user', requestId: 'r1' },
    ...over,
  };
}

const response = (body: unknown, code = 200) => ({
  code,
  statusText: code === 200 ? 'OK' : 'Not Found',
  headers: [{ key: 'Content-Type', value: 'application/json' }],
  body: typeof body === 'string' ? body : JSON.stringify(body),
  time: 123,
  size: 42,
});

describe('pre-request scripts', () => {
  it('sets variables from uuid, random, timestamp and dynamic variables', async () => {
    const out = await runScript(
      input(`
        pm.environment.set("request_id", crypto.randomUUID());
        pm.environment.set("ts", Date.now().toString());
        pm.collectionVariables.set("n", Math.floor(Math.random() * 10));
        pm.globals.set("obj", { a: 1 });
        pm.variables.set("email", pm.variables.replaceIn("{{$randomEmail}}"));
        pm.environment.unset("token");
        console.log("id", pm.environment.get("request_id"), { ok: true });
      `),
    );
    expect(out.error).toBeUndefined();
    expect(out.mutations.environment.request_id).toMatch(UUID);
    expect(Number(out.mutations.environment.ts)).toBeGreaterThan(1_600_000_000_000);
    expect(out.mutations.environment.token).toBeNull();
    expect(out.mutations.collection.n).toMatch(/^\d$/);
    expect(out.mutations.global.obj).toBe('{"a":1}');
    expect(out.variables.local.email).toMatch(/@example\.com$/);
    expect(out.variables.environment).not.toHaveProperty('token');
    expect(out.logs[0]).toEqual({ level: 'log', message: expect.stringMatching(/^id [0-9a-f-]{36} \{\n {2}"ok": true\n\}$/) });
  });

  it('resolves pm.variables.get across scopes (local > env > collection > global)', async () => {
    const out = await runScript(input(`pm.variables.set("version", "local"); console.log(pm.variables.get("version"), pm.variables.get("g"), pm.variables.replaceIn("{{base_url}}/{{version}}"));`));
    expect(out.logs[0]?.message).toBe('local global https://api.dev/local');
    expect(out.mutations.collection).toEqual({});
  });

  it('warns instead of setting environment variables when no environment is active', async () => {
    const out = await runScript(input('pm.environment.set("x", 1);', { hasEnvironment: false }));
    expect(out.mutations.environment).toEqual({});
    expect(out.logs[0]).toMatchObject({ level: 'warn', message: expect.stringContaining('no active environment') });
  });

  it('can change the request', async () => {
    const out = await runScript(
      input(`
        pm.request.headers.upsert({ key: "X-Request-Id", value: crypto.randomUUID() });
        pm.request.headers.remove("accept");
        pm.request.url.update(pm.request.url.toString() + "?debug=1");
        pm.request.body.raw = JSON.stringify({ a: 2 });
      `),
    );
    expect(out.request?.url).toBe('{{base_url}}/users?debug=1');
    expect(out.request?.headers).toEqual([{ key: 'X-Request-Id', value: expect.stringMatching(UUID) }]);
    expect(out.request?.body).toBe('{"a":2}');
    expect((await runScript(input('pm.variables.set("a", 1)'))).request).toBeNull();
  });

  it('provides btoa/atob and a Postman-legacy postman.* API', async () => {
    const out = await runScript(input('console.log(btoa("admin:123456"), atob(btoa("hé")) === "hé"); postman.setEnvironmentVariable("k", "v");'));
    expect(out.logs[0]?.message).toBe('YWRtaW46MTIzNDU2 true');
    expect(out.mutations.environment.k).toBe('v');
  });
});

describe('post-response scripts', () => {
  const run = (code: string, body: unknown = { token: 'abc', user: { id: 7, roles: ['admin'] } }, code_ = 200) =>
    runScript(input(code, { phase: 'test', label: 'Post-response script', response: response(body, code_) }));

  it('records Postman-style tests and sets env values from the response', async () => {
    const out = await run(`
      pm.test("Status code is 200", function () { pm.response.to.have.status(200); });
      pm.test("Response time is acceptable", () => pm.expect(pm.response.responseTime).to.be.below(500));
      pm.test("Has token", () => {
        const json = pm.response.json();
        pm.expect(json).to.have.property("token");
        pm.expect(json.user.roles).to.include("admin");
        pm.expect(json.user).to.deep.equal({ id: 7, roles: ["admin"] });
        pm.environment.set("token", json.token);
      });
      pm.test("Is JSON", () => { pm.response.to.have.header("content-type"); pm.response.to.be.ok; });
      pm.test("User exists", () => pm.expect(pm.response.json().user.id).to.equal(8));
    `);
    expect(out.error).toBeUndefined();
    expect(out.tests).toEqual([
      { name: 'Status code is 200', passed: true },
      { name: 'Response time is acceptable', passed: true },
      { name: 'Has token', passed: true },
      { name: 'Is JSON', passed: true },
      { name: 'User exists', passed: false, error: 'expected 7 to equal 8' },
    ]);
    expect(out.mutations.environment.token).toBe('abc');
  });

  it('supports the simplified test/expect/response API', async () => {
    const out = await run(`
      test("Status 200", () => { expect(response.status).toBe(200); });
      test("Has token", () => { const json = response.json(); expect(json.token).toBeDefined(); });
      test("Wrong", () => { expect(response.json().user.roles).toHaveLength(2); });
    `);
    expect(out.tests.map((t) => [t.name, t.passed])).toEqual([
      ['Status 200', true],
      ['Has token', true],
      ['Wrong', false],
    ]);
  });

  it('reports chai negation, types and non-JSON bodies', async () => {
    const out = await run(
      `
      pm.test("not", () => pm.expect(1).to.not.equal(2));
      pm.test("type", () => { pm.expect("x").to.be.a("string"); pm.expect([]).to.be.an("array").that.is.empty; });
      pm.test("json", () => pm.response.json());
      pm.test("status", () => pm.response.to.have.status(200));
    `,
      '<html>not json</html>',
      404,
    );
    expect(out.tests.map((t) => [t.passed, t.error ?? ''])).toEqual([
      [true, ''],
      [true, ''],
      [false, expect.stringContaining('Response body is not valid JSON')],
      [false, 'expected response to have status code 200 but got 404'],
    ]);
  });

  it('settles async tests', async () => {
    const out = await run('pm.test("async", async () => { await null; throw new Error("late failure"); });');
    expect(out.tests).toEqual([{ name: 'async', passed: false, error: 'late failure' }]);
  });
});

describe('sandbox safety and errors', () => {
  it('reports syntax and runtime errors with line numbers', async () => {
    const syntax = await runScript(input('const ok = 1;\nconst x = ;'));
    expect(syntax.error).toMatchObject({ message: expect.stringContaining('SyntaxError'), line: 2 });
    const runtime = await runScript(input('\n\nundefinedFn();'));
    expect(runtime.error).toMatchObject({ message: expect.stringContaining('undefinedFn'), line: 3 });
  });

  it('keeps logs and mutations made before a runtime error', async () => {
    const out = await runScript(input('console.log("before"); pm.environment.set("a", 1); throw new Error("boom");'));
    expect(out.error?.message).toBe('Error: boom');
    expect(out.logs[0]?.message).toBe('before');
    expect(out.mutations.environment.a).toBe('1');
  });

  it('stops infinite loops and runaway memory', async () => {
    const loop = await runScript(input('while (true) {}'));
    expect(loop.error?.message).toMatch(/timed out/);
    const memory = await runScript(input('const a = []; while (true) a.push("x".repeat(1e6));'));
    expect(memory.error).toBeDefined();
  }, 20_000);

  it('has no access to Node, the filesystem or the network', async () => {
    const out = await runScript(
      input(`
        console.log(typeof process, typeof fetch, typeof XMLHttpRequest, typeof globalThis.__input);
        try { require("fs"); } catch (e) { console.log(e.message); }
        try { pm.sendRequest("https://x"); } catch (e) { console.log(e.message); }
      `),
    );
    expect(out.logs.map((l) => l.message)).toEqual([
      'undefined undefined undefined undefined',
      "require('fs') is not available in Localman scripts",
      'pm.sendRequest is not supported in Localman scripts',
    ]);
  });

  it('offers the same dynamic variables as the request resolver', () => {
    const prelude = readFileSync(join(__dirname, '../../src/core/scripts/prelude.js'), 'utf8');
    for (const name of Object.keys(DYNAMIC_VARIABLES)) expect(prelude, name).toContain(`${name}:`);
  });
});
