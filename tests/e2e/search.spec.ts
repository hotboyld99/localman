import { expect, test } from '@playwright/test';
import { launch, type ApiWindow } from './helpers';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

test('⌘K global search and ⌘P quick open', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('User API');
    const f = await api.folders.create({ collectionId: c, parentFolderId: null, name: 'Authentication' });
    await api.requests.create({ collectionId: c, folderId: f, request: { name: 'Login', method: 'POST', url: '{{base_url}}/auth/login' } });
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Get user profile', url: '{{base_url}}/me' } });
    const b = await api.collections.create('Billing');
    await api.requests.create({ collectionId: b, folderId: null, request: { name: 'Invoices', url: 'https://billing.dev/invoices?login=1' } });
  });
  await win.reload();
  await expect(win.getByRole('treeitem').first()).toBeVisible(); // app rendered, shortcuts active

  // ⌘K: name match ranks above URL match; breadcrumb shows where it lives.
  await win.keyboard.press(`${mod}+k`);
  const search = win.getByRole('dialog', { name: 'Search' });
  await search.getByRole('combobox').fill('login');
  const options = search.getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.first()).toContainText('Login');
  await expect(options.first()).toContainText('User API › Authentication');
  await expect(options.nth(1)).toContainText('Invoices');
  await win.screenshot({ path: 'test-results/search.png' });
  await win.keyboard.press('Enter');
  await expect(search).toBeHidden();
  await expect(win.getByRole('tablist', { name: 'Open requests' }).getByRole('tab', { name: /Login/ })).toHaveAttribute('aria-selected', 'true');
  await expect(win.getByRole('treeitem').filter({ hasText: 'Login' })).toHaveAttribute('aria-selected', 'true');

  // Folders are searchable too and get expanded in the sidebar.
  await win.keyboard.press(`${mod}+k`);
  await search.getByRole('combobox').fill('billing');
  await expect(options.first()).toContainText('Billing');
  await win.keyboard.press('Enter');
  await expect(win.getByRole('treeitem').filter({ hasText: 'Invoices' })).toBeVisible();

  // ⌘P: requests only; open tabs first when empty; subsequence matching.
  await win.keyboard.press(`${mod}+p`);
  const quick = win.getByRole('dialog', { name: 'Quick Open' });
  await expect(quick.getByRole('option')).toHaveCount(3);
  await expect(quick.getByRole('option').first()).toContainText('Login');
  await quick.getByRole('combobox').fill('gtusr');
  await win.keyboard.press('ArrowDown');
  await win.keyboard.press('ArrowUp');
  await win.keyboard.press('Enter');
  await expect(win.getByRole('tablist', { name: 'Open requests' }).getByRole('tab', { name: /Get user profile/ })).toHaveAttribute('aria-selected', 'true');

  await win.keyboard.press(`${mod}+p`);
  await win.keyboard.press('Escape');
  await expect(quick).toBeHidden();
  await app.close();
});
