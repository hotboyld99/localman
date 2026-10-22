import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, type ApiWindow } from './helpers';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const tabs = (win: Page) => win.getByRole('tablist', { name: 'Open requests' }).getByRole('tab');
const tab = (win: Page, name: string) => tabs(win).filter({ hasText: name });
const treeRow = (win: Page, name: string) => win.getByRole('treeitem').filter({ hasText: name });

test('tabs: open, edit with auto save, save new request, close prompt, restore after restart', async () => {
  const appData = mkdtempSync(join(tmpdir(), 'localman-e2e-'));
  let app = await launch(appData);
  let win = await app.firstWindow();

  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('User API');
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Get User', url: 'https://x/u' } });
  });
  await win.reload();
  await treeRow(win, 'User API').dblclick();
  await treeRow(win, 'Get User').click();
  await expect(tab(win, 'Get User')).toHaveAttribute('aria-selected', 'true');

  // Editing a saved request auto-saves; the dirty marker clears by itself.
  await win.getByLabel('URL').fill('https://x/users/{{user_id}}');
  await expect(tab(win, 'Get User').getByLabel('Unsaved changes')).toBeHidden({ timeout: 3000 });
  const savedUrl = await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const id = (await api.workspace.tree()).find((n) => n.name === 'Get User')?.id ?? '';
    return (await api.requests.get(id)).url;
  });
  expect(savedUrl).toBe('https://x/users/{{user_id}}');

  // New request: Cmd+N, edit, Cmd+S asks where to save.
  await win.keyboard.press(`${mod}+n`);
  await win.getByLabel('HTTP method').selectOption('POST');
  await win.getByLabel('URL').fill('https://x/login');
  await expect(tab(win, 'New Request').getByLabel('Unsaved changes')).toBeAttached();
  await win.keyboard.press(`${mod}+s`);
  const dialog = win.getByRole('dialog', { name: 'Save Request' });
  await dialog.getByLabel('Request name').fill('Login');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(treeRow(win, 'Login')).toBeVisible();
  await expect(tab(win, 'Login')).toBeVisible();

  // Closing an unsaved draft asks first.
  await win.keyboard.press(`${mod}+n`);
  await win.getByLabel('URL').fill('https://draft');
  await win.keyboard.press(`${mod}+w`);
  await expect(win.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
  await win.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs(win)).toHaveCount(3);

  // Reorder and activate before restarting.
  await tab(win, 'Login').dragTo(tab(win, 'Get User'));
  await tab(win, 'Login').click();
  // Wait until the debounced tab snapshot is actually in the DB (a fixed delay was flaky under load).
  await expect
    .poll(
      async () =>
        win.evaluate(async () => {
          const tabs = await (globalThis as unknown as ApiWindow).api.tabs.load();
          return tabs.map((t) => [(t.draft ?? t.saved)?.name, t.isActive]);
        }),
      { timeout: 5000 },
    )
    .toEqual([
      ['Login', true],
      ['Get User', false],
      ['New Request', false],
    ]);
  await app.close();

  app = await launch(appData);
  win = await app.firstWindow();
  await expect(tabs(win)).toHaveText([/Login/, /Get User/, /New Request/]);
  await expect(tab(win, 'Login')).toHaveAttribute('aria-selected', 'true');
  await expect(win.getByLabel('URL')).toHaveValue('https://x/login');
  await tab(win, 'New Request').click();
  await expect(win.getByLabel('URL')).toHaveValue('https://draft');
  await expect(treeRow(win, 'Get User')).toBeVisible(); // expanded state restored
  await app.close();
});
