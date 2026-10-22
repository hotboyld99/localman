import { copyFile, open, rm, stat, writeFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ResponseChunk } from '@shared/ipc/contract';
import type { AppError } from '@shared/types/errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Response bodies spilled to disk. Ids are UUIDs, so a renderer cannot point at arbitrary files. */
export class TempFiles {
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  pathOf(tempId: string): string {
    if (!UUID.test(tempId)) throw { code: 'VALIDATION_ERROR', message: 'Invalid response id' } satisfies AppError;
    return join(this.dir, tempId);
  }

  async read(tempId: string, maxBytes: number): Promise<ResponseChunk> {
    const path = this.pathOf(tempId);
    const { size } = await stat(path).catch(() => {
      throw { code: 'NOT_FOUND', message: 'Response is no longer available' } satisfies AppError;
    });
    const length = Math.min(size, Math.max(0, maxBytes));
    const fh = await open(path, 'r');
    try {
      const data = new Uint8Array(length);
      await fh.read(data, 0, length, 0);
      return { data, size, truncated: length < size };
    } finally {
      await fh.close();
    }
  }

  async saveTo(target: string, source: { tempId: string } | { text: string }): Promise<void> {
    if ('tempId' in source) await copyFile(this.pathOf(source.tempId), target);
    else await writeFile(target, source.text, 'utf8');
  }

  cleanup(): Promise<void> {
    return rm(this.dir, { recursive: true, force: true });
  }
}
