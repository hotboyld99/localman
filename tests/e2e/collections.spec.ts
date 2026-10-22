import { expect, test, type Page } from '@playwright/test';
import { launch, type ApiWindow } from './helpers';

const row = (win: Page, name: string) => win.getByRole('treeitem').filter({ hasText: name });

async function renameTo(win: Page, name: string) {
  const input = win.getByRole('textbox', { name: 'Name' });
  await input.fill(name);
  await input.press('Enter');
}

test('build a tree from the sidebar: create, rename, nest, duplicate, delete + undo, drag', async () => {
  const app = await launch();
  const win = await app.firstWindow();

  await win.getByRole('button', { name: 'Create a collection' }).click();
  await renameTo(win, 'User API');
  await expect(row(win, 'User API')).toBeVisible();

  await row(win, 'User API').click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'New Folder' }).click();
  await renameTo(win, 'Auth');

  await row(win, 'Auth').click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'New Request' }).click();
  await renameTo(win, 'Login');
  await expect(row(win, 'Login')).toHaveAttribute('aria-level', '3');

  await row(win, 'Login').click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(row(win, 'Login Copy')).toBeVisible();

  // Drag the copy onto the collection row -> moves to collection root.
  await row(win, 'Login Copy').dragTo(row(win, 'User API'));
  await expect(row(win, 'Login Copy')).toHaveAttribute('aria-level', '2');

  await row(win, 'Auth').click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(row(win, 'Login')).toHaveCount(1); // only "Login Copy" remains
  await expect(row(win, 'Auth')).toHaveCount(0);
  await win.getByRole('button', { name: 'Undo' }).click();
  await expect(row(win, 'Auth')).toBeVisible();

  // Keyboard: F2 renames the selected row.
  await row(win, 'Auth').click();
  await win.keyboard.press('F2');
  await renameTo(win, 'Authentication');
  await expect(row(win, 'Authentication')).toBeVisible();

  await row(win, 'Login Copy').click({ button: 'right' });
  await win.screenshot({ path: 'test-results/tree.png' });
  await app.close();
});

test('sidebar stays virtualized with 10,000 requests', async () => {
  test.setTimeout(120_000); // seeding goes through 10k IPC round trips
  const app = await launch();
  const win = await app.firstWindow();
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('Big');
    for (let i = 0; i < 10_000; i++) {
      await api.requests.create({ collectionId: c, folderId: null, request: { name: `Request ${i}` } });
    }
  });
  await win.reload();
  await row(win, 'Big').dblclick();
  await expect(row(win, 'Request 0')).toBeVisible();
  const mounted = await win.getByRole('treeitem').count();
  expect(mounted).toBeLessThan(100);

  // Jump the scroll container directly (wheel scrolling is asynchronous and made this flaky).
  await win.getByRole('tree', { name: 'Collections' }).locator('.overflow-y-auto').evaluate((el) => {
    el.scrollTop = 26 * 9_000;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(win.getByRole('treeitem').filter({ hasText: /Request 89\d\d/ }).first()).toBeVisible();
  expect(await win.getByRole('treeitem').count()).toBeLessThan(100);
  await app.close();
});
