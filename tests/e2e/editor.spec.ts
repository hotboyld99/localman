import { expect, test, type Page } from '@playwright/test';
import type { HttpRequest } from '../../src/shared/types/domain';
import { launch, type ApiWindow } from './helpers';

const section = (win: Page, name: string) =>
  win.getByRole('tablist', { name: 'Request sections' }).getByRole('tab', { name: new RegExp(`^${name}`) });

async function savedRequest(win: Page): Promise<HttpRequest> {
  return win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const node = (await api.workspace.tree()).find((n) => n.kind === 'request');
    return api.requests.get(node?.id ?? '');
  });
}

test('request editor: params sync, headers, auth, JSON body, form-data file, settings', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  // Stub the native file dialog in the main process.
  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: ['/tmp/avatar.png'] })) as typeof dialog.showOpenDialog;
  });
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('API');
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Create user', method: 'POST' } });
  });
  await win.reload();
  await win.getByRole('treeitem').filter({ hasText: 'API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Create user' }).click();

  // URL -> params
  const url = win.getByLabel('URL');
  await url.fill('{{base_url}}/users?page=1&limit=20');
  await section(win, 'Params').click();
  await expect(win.getByLabel('Query param key').nth(1)).toHaveValue('limit');

  // params -> URL: disable "page", add "search"
  await win.getByLabel('Enable page').uncheck();
  await win.getByLabel('New Query param key').fill('search');
  await win.keyboard.type('Q'); // focus moved into the new row
  await win.getByLabel('Query param value').nth(2).fill('hello');
  await expect(url).toHaveValue('{{base_url}}/users?limit=20&searchQ=hello');

  // Headers with autocomplete list
  await section(win, 'Headers').click();
  await win.getByLabel('New Header key').fill('Content-Type');
  await win.getByLabel('Header value').first().fill('application/json');
  await expect(win.locator('datalist option[value="Authorization"]')).toHaveCount(1);

  // Auth
  await section(win, 'Auth').click();
  await win.getByLabel('Auth type').selectOption('bearer');
  await win.getByLabel('Bearer token').fill('{{token}}');

  // Raw JSON body in Monaco + Format
  await section(win, 'Body').click();
  await win.getByRole('radio', { name: 'raw' }).check();
  const editor = win.locator('.monaco-editor').first();
  await editor.click();
  await win.keyboard.type('{"name":"John","id":{{user_id}}');
  await expect(win.getByText('Valid JSON')).toBeVisible();
  await win.getByRole('button', { name: 'Format' }).click();
  await win.screenshot({ path: 'test-results/editor.png' });

  // Settings override
  await section(win, 'Settings').click();
  await win.getByLabel('Timeout (ms)').fill('5000');

  await expect
    .poll(async () => {
      const r = await savedRequest(win);
      return [r.url, r.settings.timeoutMs, r.body.type === 'raw' ? r.body.content : ''];
    }, { timeout: 5000 })
    .toEqual(['{{base_url}}/users?limit=20&searchQ=hello', 5000, '{\n  "name": "John",\n  "id": {{user_id}}\n}']);
  const saved = await savedRequest(win);
  expect(saved.auth).toEqual({ type: 'bearer', token: '{{token}}' });
  expect(saved.params.map((p) => [p.key, p.enabled])).toEqual([
    ['page', false],
    ['limit', true],
    ['searchQ', true],
  ]);
  expect(saved.headers.map((h) => [h.key, h.value])).toEqual([['Content-Type', 'application/json']]);

  // form-data with a file field; switching back to raw keeps the JSON.
  await section(win, 'Body').click();
  await win.getByRole('radio', { name: 'form-data' }).check();
  await win.getByLabel('New Form field key').fill('avatar');
  await win.getByLabel('Type of avatar').selectOption('file');
  await win.getByRole('button', { name: 'Select file…' }).click();
  await expect(win.getByText('/tmp/avatar.png')).toBeVisible();
  await expect
    .poll(async () => (await savedRequest(win)).body, { timeout: 5000 })
    .toMatchObject({ type: 'form-data', fields: [{ key: 'avatar', kind: 'file', value: '/tmp/avatar.png' }] });
  await win.getByRole('radio', { name: 'raw' }).check();
  await expect(win.getByText('Valid JSON')).toBeVisible();

  await app.close();
});
