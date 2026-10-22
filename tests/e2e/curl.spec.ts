import { expect, test } from '@playwright/test';
import { launch, type ApiWindow } from './helpers';

const CURL = `curl -X POST \\
  'https://api.example.com/login' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer xxx' \\
  -d '{"username":"admin","password":"123456"}'`;

test('cURL: import from raw text, paste into the URL bar, copy as cURL', async () => {
  const app = await launch();
  const win = await app.firstWindow();

  // Import → Raw text
  await win.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = win.getByRole('dialog', { name: 'Import' });
  await dialog.getByLabel('Raw text').fill(CURL);
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog).toContainText('Format: cURL');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(win.getByLabel('HTTP method')).toHaveValue('POST');
  await expect(win.getByLabel('URL', { exact: true })).toHaveValue('https://api.example.com/login');
  await win.getByRole('tablist', { name: 'Request sections' }).getByRole('tab', { name: /^Headers/ }).click();
  await expect(win.getByLabel('Header value', { exact: true }).nth(1)).toHaveValue('Bearer xxx');

  // Paste a cURL command into the URL bar of a new request.
  await win.getByRole('button', { name: 'New Request' }).first().click();
  await win.getByLabel('URL', { exact: true }).evaluate((el, text) => {
    // Runs in the page; the test tsconfig has no DOM lib, so reach the constructors via globalThis.
    const dom = globalThis as unknown as {
      DataTransfer: new () => { setData(type: string, value: string): void };
      ClipboardEvent: new (type: string, init: object) => Event;
    };
    const data = new dom.DataTransfer();
    data.setData('text/plain', text);
    el.dispatchEvent(new dom.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, "curl -u admin:secret 'https://x.dev/items?page=2' -X PUT -d 'a=1&b=2'");
  await expect(win.getByLabel('HTTP method')).toHaveValue('PUT');
  await expect(win.getByLabel('URL', { exact: true })).toHaveValue('https://x.dev/items?page=2');

  // Copy as cURL from the sidebar context menu.
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('API');
    await api.requests.create({
      collectionId: c,
      folderId: null,
      request: { name: 'Create', method: 'POST', url: 'https://api.example.com/users', body: { type: 'raw', language: 'json', content: '{"name":"John"}' } },
    });
  });
  await win.reload();
  await win.getByRole('treeitem').filter({ hasText: 'API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Create' }).click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'Copy as cURL', exact: true }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Copied as cURL' })).toBeVisible();
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(copied).toBe(
    "curl --request POST \\\n  --url 'https://api.example.com/users' \\\n  --header 'Content-Type: application/json' \\\n  --data '{\"name\":\"John\"}'",
  );
  await app.close();
});
