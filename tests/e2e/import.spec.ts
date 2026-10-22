import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launch } from './helpers';

const fixtures = resolve('tests/fixtures/postman');

async function stubOpenDialog(app: ElectronApplication, path: string) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, path);
}

const summary = (win: Page) => win.getByRole('dialog', { name: 'Import' }).getByLabel('Import summary');

test('import wizard: file → preview with warnings → import; pasted environment', async () => {
  const app = await launch();
  const win = await app.firstWindow();
  await stubOpenDialog(app, join(fixtures, 'legacy-v2.0.json'));

  await win.getByRole('button', { name: 'Import Postman Collection' }).click();
  await win.getByRole('button', { name: 'Choose file…' }).click();
  const dialog = win.getByRole('dialog', { name: 'Import' });
  await expect(dialog).toContainText('Postman Collection v2.0');
  await expect(summary(win)).toContainText('Requests4');
  await expect(dialog).toContainText('Unsupported Postman feature: example responses (2)');
  await win.screenshot({ path: 'test-results/import-preview.png' });
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Imported 1 collection.' })).toBeVisible();
  await expect(win.getByRole('treeitem').filter({ hasText: 'Legacy v2.0' })).toBeVisible();
  await expect(win.getByRole('treeitem').filter({ hasText: 'Bearer v2.0' })).toBeVisible();

  // Paste a Postman environment.
  await win.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByLabel('Raw text').fill(JSON.stringify({ name: 'Staging', values: [{ key: 'base_url', value: 'https://stg', enabled: true }] }));
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(summary(win)).toContainText('Environments1');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(win.getByLabel('Active environment').locator('option', { hasText: 'Staging' })).toHaveCount(1);

  // Unsupported input shows a clear error and stays on the first step.
  await win.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByLabel('Raw text').fill('{"openapi":"3.0.0"}');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('alert')).toContainText('OpenAPI / Swagger import is not supported yet.');
  await app.close();
});

test('imports a ~50 MB collection without freezing and reports progress', async () => {
  test.setTimeout(180_000);
  const dir = mkdtempSync(join(tmpdir(), 'localman-big-'));
  const file = join(dir, 'large.json');
  const body = JSON.stringify({ data: 'x'.repeat(2200) });
  const item = Array.from({ length: 20 }, (_, f) => ({
    name: `Folder ${f}`,
    item: Array.from({ length: 1000 }, (_, i) => ({
      name: `Request ${f}-${i}`,
      request: { method: 'POST', url: `{{base_url}}/items/${i}?page=${i}`, header: [{ key: 'Content-Type', value: 'application/json' }], body: { mode: 'raw', raw: body } },
    })),
  }));
  writeFileSync(file, JSON.stringify({ info: { name: 'Large', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item }));
  expect(statSync(file).size).toBeGreaterThan(45 * 1024 * 1024);

  const app = await launch();
  const win = await app.firstWindow();
  await stubOpenDialog(app, file);
  await win.getByRole('button', { name: 'Import', exact: true }).click();
  await win.getByRole('button', { name: 'Choose file…' }).click();
  await expect(summary(win)).toContainText('Requests20,000', { timeout: 60_000 });

  // The UI keeps responding while the import runs.
  await win.getByRole('dialog', { name: 'Import' }).getByRole('button', { name: 'Import' }).click();
  await expect(win.getByRole('status').filter({ hasText: /Importing requests… \d+ \/ 20000/ })).toBeVisible({ timeout: 30_000 });
  await expect(win.getByRole('treeitem').filter({ hasText: 'Large' })).toBeVisible({ timeout: 120_000 });
  const count = await win.evaluate(async () => {
    const api = (globalThis as unknown as { api: import('../../src/shared/ipc/contract').ElectronAPI }).api;
    return (await api.workspace.tree()).filter((n) => n.kind === 'request').length;
  });
  expect(count).toBe(20_000);
  await app.close();
});
