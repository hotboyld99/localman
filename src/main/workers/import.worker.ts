import { parentPort, workerData } from 'node:worker_threads';
import { parseImportSource, type ImportSource } from '@core/importers/parse-source';
import { toAppError } from '@shared/types/errors';

// Parsing a 50 MB export blocks for seconds; doing it here keeps the main process responsive.
parseImportSource(workerData as ImportSource, (progress) => parentPort?.postMessage({ type: 'progress', progress }))
  .then((parsed) => parentPort?.postMessage({ type: 'done', parsed }))
  .catch((err: unknown) => {
    const code = (err as { code?: string }).code;
    const error = code === 'VALIDATION_ERROR' || code === 'ENOENT' ? { code: 'VALIDATION_ERROR', message: (err as Error).message } : toAppError(err);
    parentPort?.postMessage({ type: 'error', error });
  });
