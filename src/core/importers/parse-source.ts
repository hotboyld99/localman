import { open, stat } from 'node:fs/promises';
import { curlImporter } from './curl-importer';
import { detectImporter, UnsupportedFormatError } from './registry';
import type { ImportAnalysis, ImportResult } from './types';

export type ImportSource = { path: string } | { text: string };

export interface ImportProgress {
  phase: 'reading' | 'parsing' | 'importing';
  done: number;
  total: number;
}

export interface ParsedImport {
  analysis: ImportAnalysis;
  result: ImportResult;
}

const CHUNK = 1024 * 1024;

/** Reads a file in chunks so progress can be reported for very large exports. */
async function readWithProgress(path: string, onProgress: (p: ImportProgress) => void): Promise<string> {
  const { size } = await stat(path);
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.allocUnsafe(size);
    let done = 0;
    while (done < size) {
      const { bytesRead } = await fh.read(buf, done, Math.min(CHUNK, size - done), done);
      if (!bytesRead) break;
      done += bytesRead;
      onProgress({ phase: 'reading', done, total: size });
    }
    return buf.subarray(0, done).toString('utf8');
  } finally {
    await fh.close();
  }
}

/** Read → JSON.parse → detect format → convert. Runs inside the import worker (and directly in tests). */
export async function parseImportSource(source: ImportSource, onProgress: (p: ImportProgress) => void = () => undefined): Promise<ParsedImport> {
  const text = 'path' in source ? await readWithProgress(source.path, onProgress) : source.text;
  onProgress({ phase: 'parsing', done: 0, total: 1 });
  // Text formats first: a cURL command is not JSON.
  if (curlImporter.canImport(text)) return { analysis: curlImporter.analyze(text), result: await curlImporter.import(text) };
  let input: unknown;
  try {
    input = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new UnsupportedFormatError(`Expected a cURL command or Postman JSON, but the JSON is invalid: ${(err as Error).message}`);
  }
  const importer = detectImporter(input);
  const analysis = importer.analyze(input);
  const result = await importer.import(input);
  onProgress({ phase: 'parsing', done: 1, total: 1 });
  return { analysis, result };
}
