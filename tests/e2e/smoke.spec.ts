import { expect, test } from '@playwright/test';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, type ApiWindow } from './helpers';

test('app launches, renders shell and talks to main over IPC', async () => {
  // Isolated data dir so e2e never touches the real workspace.
  const appData = mkdtempSync(join(tmpdir(), 'localman-e2e-'));
  const app = await launch(appData);
  const win = await app.firstWindow();

  await expect(win.getByRole('heading', { name: 'Welcome to Localman' })).toBeVisible();
  await expect(win.getByText(appData)).toBeVisible();

  const isolated = await win.evaluate(() => typeof (globalThis as unknown as ApiWindow).require);
  expect(isolated).toBe('undefined');

  await win.screenshot({ path: 'test-results/smoke.png' });
  await app.close();
});

test('workspace data persists in SQLite across restarts', async () => {
  const appData = mkdtempSync(join(tmpdir(), 'localman-e2e-'));
  let app = await launch(appData);
  let win = await app.firstWindow();
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('E2E API');
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Ping', url: 'https://httpbin.org/get' } });
  });
  const err = await win.evaluate(() =>
    (globalThis as unknown as ApiWindow).api.collections.create('').catch((e: unknown) => e),
  );
  expect(err).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Name is required' });
  await app.close();
  expect(existsSync(join(appData, process.platform === 'linux' ? 'localman' : 'Localman', 'localman.db'))).toBe(true);

  app = await launch(appData);
  win = await app.firstWindow();
  const names = await win.evaluate(async () =>
    (await (globalThis as unknown as ApiWindow).api.workspace.tree()).map((n) => n.name),
  );
  expect(names).toEqual(['E2E API', 'Ping']);
  await app.close();
});
