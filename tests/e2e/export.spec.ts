import { expect, test, type ElectronApplication } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Ajv from 'ajv-draft-04';
import { launch } from './helpers';

const fixtures = resolve('tests/fixtures/postman');
const schema = JSON.parse(readFileSync(join(fixtures, 'schema/collection-v2.1.json'), 'utf8')) as object;

async function stubDialogs(app: ElectronApplication, open: string, save: string) {
  await app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [paths.open] })) as typeof dialog.showOpenDialog;
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: paths.save })) as typeof dialog.showSaveDialog;
    },
    { open, save },
  );
}

test('export a collection to Postman v2.1, then import the exported file back', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'localman-export-')), 'out.postman_collection.json');
  const app = await launch();
  const win = await app.firstWindow();
  await stubDialogs(app, join(fixtures, 'auth.json'), out);

  await win.getByRole('button', { name: 'Import', exact: true }).click();
  await win.getByRole('button', { name: 'Choose file…' }).click();
  await win.getByRole('dialog', { name: 'Import' }).getByRole('button', { name: 'Import' }).click();

  await win.getByRole('treeitem').filter({ hasText: 'Auth API' }).click({ button: 'right' });
  await win.getByRole('menuitem', { name: 'Export…' }).click();
  const dialog = win.getByRole('dialog', { name: 'Export Auth API' });
  await expect(dialog).toContainText('Postman Collection v2.1');
  await dialog.getByLabel('Include secret variable values').check();
  await expect(dialog.getByRole('alert')).toContainText('plain text');
  await dialog.getByRole('button', { name: 'Export…' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Exported “Auth API”.' })).toBeVisible();

  const json = JSON.parse(readFileSync(out, 'utf8'));
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
  expect(validate(json), JSON.stringify(validate.errors)).toBe(true);
  expect(json.auth).toEqual({ type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] });
  expect(json.item.map((i: { name: string }) => i.name)).toEqual([
    'Basic folder',
    'API key in query',
    'API key in header',
    'No auth',
    'OAuth2',
    'Inherits bearer',
  ]);

  // Round trip through the UI: the exported file imports as a second identical collection.
  await stubDialogs(app, out, out);
  await win.getByRole('button', { name: 'Import', exact: true }).click();
  await win.getByRole('button', { name: 'Choose file…' }).click();
  await expect(win.getByRole('dialog', { name: 'Import' }).getByLabel('Import summary')).toContainText('Requests6');
  await win.getByRole('dialog', { name: 'Import' }).getByRole('button', { name: 'Import' }).click();
  await expect(win.getByRole('treeitem').filter({ hasText: 'Auth API' })).toHaveCount(2);
  await app.close();
});
