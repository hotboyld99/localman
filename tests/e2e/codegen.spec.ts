import { expect, test } from '@playwright/test';
import { launch, type ApiWindow } from './helpers';

test('Generate Code: languages, resolve variables toggle, copy, remembers choice', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('API');
    await api.variables.saveCollection(c, [{ id: '1', key: 'base_url', value: 'https://api.example.com', enabled: true, isSecret: false }]);
    await api.requests.create({
      collectionId: c,
      folderId: null,
      request: { name: 'Create user', method: 'POST', url: '{{base_url}}/users', body: { type: 'raw', language: 'json', content: '{"name":"John"}' } },
    });
  });
  await win.reload();
  await win.getByRole('treeitem').filter({ hasText: 'API' }).dblclick();
  await win.getByRole('treeitem').filter({ hasText: 'Create user' }).click();

  await win.getByRole('button', { name: 'Generate Code' }).click();
  const dialog = win.getByRole('dialog', { name: 'Generate Code' });
  await expect(dialog.getByRole('option')).toHaveCount(19);
  await dialog.getByRole('option', { name: 'Python - Requests' }).click();
  const editor = dialog.locator('.monaco-editor');
  await expect(editor).toContainText('url = "{{base_url}}/users"');
  await expect(editor).toContainText('json=payload');

  await dialog.getByLabel('Resolve environment variables').check();
  await expect(editor).toContainText('url = "https://api.example.com/users"');
  await win.screenshot({ path: 'test-results/codegen.png' });

  await dialog.getByRole('button', { name: 'Copy Code' }).click();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('import requests');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Reopening from the sidebar context menu remembers language and toggle.
  await win.getByRole('treeitem').filter({ hasText: 'Create user' }).click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'Generate Code' }).click();
  await expect(dialog.getByRole('option', { name: 'Python - Requests' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByLabel('Resolve environment variables')).toBeChecked();
  await dialog.getByRole('option', { name: 'Go - net/http' }).click();
  await expect(editor).toContainText('http.NewRequest("POST", endpoint');
  await app.close();
});
