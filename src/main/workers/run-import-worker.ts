import type { ImportProgress, ImportSource, ParsedImport } from '@core/importers/parse-source';
import type { AppError } from '@shared/types/errors';
import createImportWorker from './import.worker?nodeWorker';

type Message =
  | { type: 'progress'; progress: ImportProgress }
  | { type: 'done'; parsed: ParsedImport }
  | { type: 'error'; error: AppError };

/** Parses an import source in a worker thread; one worker per import. */
export function runImportWorker(source: ImportSource, onProgress: (p: ImportProgress) => void): Promise<ParsedImport> {
  return new Promise((resolve, reject) => {
    const worker = createImportWorker({ workerData: source });
    worker.on('message', (m: Message) => {
      if (m.type === 'progress') onProgress(m.progress);
      else {
        void worker.terminate();
        if (m.type === 'done') resolve(m.parsed);
        else reject(m.error);
      }
    });
    worker.on('error', (err) => reject({ code: 'UNKNOWN_ERROR', message: 'Import failed', details: err.message } satisfies AppError));
  });
}
