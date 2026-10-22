import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type ApiWindow } from './helpers';

let server: Server;
let base: string;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ token: 'tok-123', requestId: req.headers['x-request-id'] ?? null, path: req.url }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

test('scripts: pre-request sets variables, post-response tests and saves a token', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  await win.evaluate(async (url) => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('API');
    const e = await api.environments.create('Dev');
    await api.environments.update(e, { variables: [{ id: '1', key: 'base_url', value: url, enabled: true, isSecret: false }] });
    await api.environments.setActive(e);
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Login', method: 'POST', url: '{{base_url}}/login/{{request_id}}' } });
  }, base);
  await win.reload();
  await win.getByRole('treeitem').filter({ hasText: 'API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Login' }).click();

  await win.getByRole('tablist', { name: 'Request sections' }).getByRole('tab', { name: /^Scripts/ }).click();
  const snippets = win.getByRole('complementary', { name: 'Snippets' });
  await snippets.getByRole('button', { name: 'Set a random UUID' }).click();
  await expect(win.locator('.monaco-editor').first()).toContainText('pm.environment.set("request_id", crypto.randomUUID());');

  await win.getByRole('tab', { name: 'Post-response' }).click();
  await snippets.getByRole('button', { name: 'Status code is 200' }).click();
  await snippets.getByRole('button', { name: 'Save a value from the JSON response' }).click();
  await snippets.getByRole('button', { name: 'Log the response' }).click();
  await win.screenshot({ path: 'test-results/scripts-editor.png' });

  await win.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(win.getByText('Status:')).toContainText('200');
  const tabs = win.getByRole('tablist', { name: 'Response sections' });
  await tabs.getByRole('tab', { name: 'Tests 1/1' }).click();
  await expect(win.getByLabel('Test results')).toContainText('✓Status code is 200');
  await expect(win.getByLabel('Test summary')).toHaveText('1 passed');

  await tabs.getByRole('tab', { name: 'Console' }).click();
  await expect(win.getByLabel('Console')).toContainText('"token": "tok-123"');

  // The pre-request UUID was used in the URL, and the token was saved to the environment.
  const vars = await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    return (await api.environments.list())[0]!.variables.map((v) => [v.key, v.value]);
  });
  const requestId = vars.find(([k]) => k === 'request_id')?.[1];
  expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(vars).toContainEqual(['token', 'tok-123']);
  await expect(win.getByLabel('URL', { exact: true }).locator('xpath=..').locator('[data-var="request_id"]')).toHaveClass(/emerald/);
  await win.screenshot({ path: 'test-results/scripts-tests.png' });
  await app.close();
});

test('a broken pre-request script shows a script error and does not send', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  await win.evaluate(async (url) => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('API');
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Broken', url: `${url}/x`, scripts: { preRequest: 'console.log("before");\nnotDefined();' } } });
  }, base);
  await win.reload();
  await win.getByRole('treeitem').filter({ hasText: 'API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Broken' }).click();
  await win.getByRole('button', { name: 'Send', exact: true }).click();
  const failure = win.getByRole('alert').filter({ hasText: 'Request failed' });
  await expect(failure).toContainText('Pre-request script failed: ReferenceError');
  await failure.getByRole('button', { name: /Technical details/ }).click();
  await expect(failure).toContainText('before');
  await expect(failure).toContainText('line 2');
  await app.close();
});
