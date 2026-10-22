import { expect, test, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { launch, type ApiWindow } from './helpers';

let server: Server;
let base: string;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/users/123') {
      res.setHeader('set-cookie', ['session_id=abc; Path=/; HttpOnly']);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ data: { users: [{ id: 123, auth: req.headers.authorization }] } }));
    } else if (url.pathname === '/slow') {
      setTimeout(() => res.end('late'), 5000);
    } else if (url.pathname === '/big') {
      res.setHeader('content-type', 'text/plain');
      res.end('x'.repeat(6 * 1024 * 1024));
    } else if (url.pathname === '/image.png') {
      res.setHeader('content-type', 'image/png');
      // 1x1 transparent PNG
      res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));
    } else {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const responseTab = (win: Page, name: string) =>
  win.getByRole('tablist', { name: 'Response sections' }).getByRole('tab', { name: new RegExp(`^${name}`) });

test('environments, variables, send, response viewer and history', async () => {
  test.setTimeout(60_000);
  const app = await launch();
  const win = await app.firstWindow();

  // Collection with bearer auth from a secret env variable; request inherits it.
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('User API');
    await api.nodes.setAuth({ kind: 'collection', id: c }, { type: 'bearer', token: '{{token}}' });
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Get user', url: '{{base_url}}/users/{{user_id}}' } });
  });
  await win.reload();

  // Create an environment from the sidebar.
  await win.getByRole('tab', { name: 'Environments' }).click();
  await win.getByRole('button', { name: 'New Environment' }).click();
  const dialog = win.getByRole('dialog', { name: 'Environments' });
  await dialog.getByLabel('Environment name').fill('Development');
  const vars: [string, string][] = [
    ['base_url', base],
    ['user_id', '123'],
    ['token', 'secret-token-123456'],
  ];
  for (const [key, value] of vars) {
    await dialog.getByLabel('New Variable key').fill(key);
    await dialog.getByLabel('Variable value', { exact: true }).last().fill(value);
  }
  await dialog.getByLabel('Secret token').check();
  await expect(dialog.getByLabel('Variable value', { exact: true }).last()).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await win.getByLabel('Active environment').selectOption({ label: 'Development' });

  // Open request; variables are highlighted and hover shows the (masked) value.
  await win.getByRole('tab', { name: 'Collections' }).click();
  await win.getByRole('treeitem').filter({ hasText: 'User API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Get user' }).click();
  const userIdVar = win.locator('[data-var="user_id"]');
  await expect(userIdVar).toHaveClass(/emerald/);
  await win.getByLabel('URL').hover({ position: { x: 5, y: 5 } });
  const box = await userIdVar.boundingBox();
  await win.mouse.move(box!.x + 5, box!.y + box!.height / 2);
  await expect(win.getByRole('tooltip')).toContainText('123');

  // Send with Cmd+Enter.
  await win.getByLabel('URL').click();
  await win.keyboard.press(`${mod}+Enter`);
  await expect(win.getByText('Status:')).toContainText('200 OK');
  await expect(win.getByText(/^Time:/)).toBeVisible();
  await expect(win.locator('.monaco-editor').last()).toContainText('"auth": "Bearer secret-token-123456"');

  // JSON path of the cursor position.
  await win.locator('.monaco-editor').last().getByText('123', { exact: true }).first().click();
  await expect(win.getByLabel('JSON path')).toHaveText('data.users[0].id');

  await responseTab(win, 'Headers').click();
  await expect(win.getByRole('table', { name: 'Response headers' })).toContainText('content-type');
  await responseTab(win, 'Cookies').click();
  await expect(win.getByRole('table', { name: 'Cookies' })).toContainText('session_id');
  await responseTab(win, 'Console').click();
  await expect(win.getByLabel('Console')).toContainText('GET http://127.0.0.1');
  await expect(win.getByLabel('Console')).not.toContainText('secret-token-123456');

  // History records the request; opening it creates a new tab.
  await win.getByRole('tab', { name: 'History' }).click();
  const entry = win.getByRole('button', { name: /GET http:\/\/127\.0\.0\.1.*users\/123/ });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(win.getByRole('tablist', { name: 'Open requests' }).getByRole('tab')).toHaveCount(2);

  // Error, cancel, large and binary responses.
  const sendUrl = async (url: string) => {
    await win.getByLabel('URL').fill(url);
    await win.getByRole('button', { name: 'Send', exact: true }).click();
  };
  await sendUrl('http://127.0.0.1:1/');
  const failure = win.getByRole('alert').filter({ hasText: 'Request failed' });
  await expect(failure).toContainText('Could not connect to 127.0.0.1:1');
  await win.getByRole('button', { name: /Technical details/ }).click();
  await expect(failure).toContainText('ECONNREFUSED');

  await sendUrl(`${base}/slow`);
  await expect(win.getByRole('status')).toContainText('Sending');
  await win.getByRole('button', { name: 'Cancel' }).first().click();
  await expect(win.getByText('Request cancelled.')).toBeVisible();

  await sendUrl(`${base}/big`);
  await expect(win.getByText('Large response detected')).toBeVisible();
  await win.getByRole('button', { name: 'View Raw' }).click();
  await expect(win.getByText(/Showing the first 2\.0 MB/)).toBeVisible();

  await sendUrl(`${base}/image.png`);
  await expect(win.getByRole('img', { name: 'Response preview' })).toBeVisible();

  await win.screenshot({ path: 'test-results/send.png' });
  await app.close();
});
