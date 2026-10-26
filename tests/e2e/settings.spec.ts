import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, type ApiWindow } from './helpers';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

test('settings: appearance, request defaults, history limit, backup and restore', async () => {
  const appData = mkdtempSync(join(tmpdir(), 'localman-e2e-'));
  const backupFile = join(mkdtempSync(join(tmpdir(), 'localman-bak-')), 'localman-backup.json');
  let app = await launch(appData);
  let win = await app.firstWindow();
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    const c = await api.collections.create('Kept API');
    await api.requests.create({ collectionId: c, folderId: null, request: { name: 'Ping', url: 'https://x.dev' } });
    const e = await api.environments.create('Dev');
    await api.environments.update(e, { variables: [{ id: '1', key: 'token', value: 'tok-secret', enabled: true, isSecret: true }] });
  });

  // Shortcuts exist once the app has rendered.
  await expect(win.getByRole('heading', { name: 'Welcome to Localman' })).toBeVisible();
  await win.keyboard.press(`${mod}+,`);
  const dialog = win.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();

  // Appearance applies immediately.
  await dialog.getByLabel('Theme').selectOption('light');
  await expect(win.locator('html')).toHaveAttribute('data-theme', 'light');
  await win.screenshot({ path: 'test-results/settings-light.png' });
  await dialog.getByLabel('Theme').selectOption('system');
  await expect(win.locator('html')).not.toHaveAttribute('data-theme', /./);
  await dialog.getByLabel('Font size').selectOption('16');
  await expect(win.locator('html')).toHaveAttribute('style', /font-size: 123/);
  await dialog.getByLabel('Code font').fill('Courier New, monospace');
  await dialog.getByLabel('Code font').press('Enter');
  await expect(win.locator('html')).toHaveAttribute('style', /--code-font: Courier New, monospace/);
  await dialog.getByLabel('Code font').fill('');
  await dialog.getByLabel('Code font').press('Enter');
  await expect(win.locator('html')).not.toHaveAttribute('style', /--code-font/);
  await dialog.getByRole('switch', { name: 'Auto save requests' }).click();
  await expect(dialog.getByRole('switch', { name: 'Auto save requests' })).toHaveAttribute('aria-checked', 'false');

  await dialog.getByRole('button', { name: 'Requests' }).click();
  await dialog.getByLabel('Request timeout').selectOption({ label: '10 seconds' });
  await dialog.getByRole('switch', { name: 'SSL certificate verification' }).click();

  await dialog.getByRole('button', { name: 'History' }).click();
  await dialog.getByLabel('Max history').selectOption({ label: 'Unlimited' });

  await dialog.getByRole('button', { name: 'Privacy' }).click();
  await expect(dialog).toContainText('No analytics or telemetry.');
  await dialog.getByRole('button', { name: 'About' }).click();
  await expect(dialog).toContainText(/Electron\s*\d+/);

  // Backup (without secrets) through the main-process save dialog.
  await app.evaluate(({ dialog: d }, file) => {
    d.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as typeof d.showSaveDialog;
    d.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof d.showOpenDialog;
  }, backupFile);
  await dialog.getByRole('button', { name: 'Data' }).click();
  await expect(dialog).toContainText(appData);
  await dialog.getByRole('button', { name: 'Backup Data…' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Backup saved.' })).toBeVisible();
  const backup = JSON.parse(readFileSync(backupFile, 'utf8'));
  expect(backup).toMatchObject({ format: 'localman-backup', includesSecrets: false, settings: { theme: 'system', fontSize: 16, autoSave: false, requestTimeoutMs: 10_000, verifySsl: false, historyLimit: null } });
  expect(JSON.stringify(backup)).not.toContain('tok-secret');
  await win.keyboard.press('Escape');

  // Change things, then restore with Replace.
  await win.evaluate(async () => {
    const { api } = globalThis as unknown as ApiWindow;
    await api.collections.create('Created after backup');
    await api.app.updateSettings({ theme: 'dark' });
  });
  await win.keyboard.press(`${mod}+,`);
  await dialog.getByRole('button', { name: 'Data' }).click();
  await dialog.getByRole('button', { name: 'Restore Backup…' }).click();
  const preview = dialog.getByLabel('Restore preview');
  await expect(preview).toContainText('Collections: 1 · Requests: 1 · Environments: 1');
  await expect(preview).toContainText('Secret values were not included');
  await preview.getByLabel('Replace existing data').check();
  await expect(preview.getByRole('alert')).toContainText('will be deleted');
  await preview.getByRole('button', { name: 'Replace and Restore' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Workspace restored from backup.' })).toBeVisible();
  await win.keyboard.press('Escape');
  await expect(win.getByRole('treeitem')).toHaveText([/Kept API/]);
  await expect(win.locator('html')).not.toHaveAttribute('data-theme', /./);
  await app.close();

  // Settings survive a restart.
  app = await launch(appData);
  win = await app.firstWindow();
  await expect(win.locator('html')).toHaveAttribute('style', /font-size: 123/);
  const settings = await win.evaluate(() => (globalThis as unknown as ApiWindow).api.app.settings());
  expect(settings).toMatchObject({ theme: 'system', requestTimeoutMs: 10_000, historyLimit: null, autoSave: false });
  await app.close();
});
