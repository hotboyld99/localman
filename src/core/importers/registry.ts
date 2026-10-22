import { backupImporter } from './backup-importer';
import { postmanCollectionImporter } from './postman-collection-importer';
import { postmanEnvironmentImporter } from './postman-environment-importer';
import type { Importer } from './types';

/** JSON formats tried in order (text formats such as cURL are checked first in parse-source). OpenAPI/Swagger (Phase 3) register here. */
export const importers: Importer[] = [backupImporter, postmanCollectionImporter, postmanEnvironmentImporter];

export class UnsupportedFormatError extends Error {
  readonly code = 'VALIDATION_ERROR';
}

/** Picks the importer for parsed input, with a helpful message for known-but-unsupported formats. */
export function detectImporter(input: unknown): Importer {
  const found = importers.find((i) => i.canImport(input));
  if (found) return found;
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  if (Array.isArray(o['requests']) && Array.isArray(o['order'])) {
    throw new UnsupportedFormatError('Postman Collection v1 is not supported. Re-export it from Postman as Collection v2.1.');
  }
  if (typeof o['openapi'] === 'string' || typeof o['swagger'] === 'string') {
    throw new UnsupportedFormatError('OpenAPI / Swagger import is not supported yet.');
  }
  throw new UnsupportedFormatError('Unrecognized file. Expected a Postman Collection (v2.0/v2.1), Postman Environment or Localman backup JSON.');
}
