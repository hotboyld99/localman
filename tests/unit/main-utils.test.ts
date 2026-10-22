import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { debounce } from '@shared/utils/debounce';
import { logger, setLogFile, setLogLevel } from '../../src/main/services/logger';
import { TempFiles } from '../../src/main/services/temp-files';

describe('TempFiles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'localman-temp-'));
  const temp = new TempFiles(join(dir, 'responses'));
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it('reads a bounded prefix and reports truncation', async () => {
    writeFileSync(temp.pathOf(id), 'hello world');
    expect(await temp.read(id, 5)).toEqual({ data: new Uint8Array(Buffer.from('hello')), size: 11, truncated: true });
    expect((await temp.read(id, 100)).truncated).toBe(false);
  });

  it('only accepts UUID ids, so the renderer cannot point at other files', () => {
    expect(() => temp.pathOf('../../etc/passwd')).toThrow();
    expect(() => temp.pathOf('x')).toThrow();
  });

  it('reports missing responses and saves to a target path', async () => {
    await expect(temp.read('1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', 10)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await temp.saveTo(join(dir, 'copy.bin'), { tempId: id });
    await temp.saveTo(join(dir, 'text.txt'), { text: 'inline' });
    expect(readFileSync(join(dir, 'copy.bin'), 'utf8')).toBe('hello world');
    expect(readFileSync(join(dir, 'text.txt'), 'utf8')).toBe('inline');
    await temp.cleanup();
    expect(existsSync(temp.dir)).toBe(false);
  });
});

describe('logger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('filters by level and appends to the log file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'localman-log-'));
    const file = join(dir, 'localman.log');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setLogFile(file);
    setLogLevel('warn');
    logger.info('hidden');
    logger.warn('shown');
    logger.error('boom');
    setLogLevel('debug');
    logger.debug('details');
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('hidden');
    expect(text).toMatch(/WARN shown\n.*ERROR boom\n.*DEBUG details\n$/);
  });

  it('rotates the file past 5 MB', () => {
    const dir = mkdtempSync(join(tmpdir(), 'localman-log-'));
    const file = join(dir, 'localman.log');
    writeFileSync(file, 'x'.repeat(5 * 1024 * 1024 + 1));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setLogFile(file);
    setLogLevel('warn');
    logger.warn('fresh');
    expect(readFileSync(file, 'utf8')).toMatch(/WARN fresh\n$/);
    expect(existsSync(`${file}.1`)).toBe(true);
  });
});

describe('debounce', () => {
  it('runs once after the delay with the latest args; flush and cancel', () => {
    vi.useFakeTimers();
    const calls: number[] = [];
    const d = debounce((n: number) => calls.push(n), 100);
    d(1);
    d(2);
    vi.advanceTimersByTime(99);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual([2]);
    d(3);
    d.flush();
    expect(calls).toEqual([2, 3]);
    d(4);
    d.cancel();
    vi.advanceTimersByTime(500);
    expect(calls).toEqual([2, 3]);
    d.flush();
    expect(calls).toEqual([2, 3]);
    vi.useRealTimers();
  });
});
