import type { PmEnvironment } from '../postman/types';
import { parseVariables } from '../postman/parser';
import { analysisOf, type Importer, type ImportResult } from './types';

function isPostmanEnvironment(input: unknown): input is PmEnvironment {
  if (typeof input !== 'object' || input === null) return false;
  const e = input as PmEnvironment & { info?: unknown; item?: unknown };
  return Array.isArray(e.values) && !e.info && !e.item && (typeof e.name === 'string' || e._postman_variable_scope !== undefined);
}

function run(input: unknown): ImportResult {
  if (!isPostmanEnvironment(input)) throw new Error('Not a Postman environment');
  const scope = input._postman_variable_scope;
  return {
    collections: [],
    environments: [{ name: input.name?.trim() || (scope === 'globals' ? 'Globals' : 'Imported Environment'), variables: parseVariables(input.values, () => crypto.randomUUID()) }],
    warnings: [],
  };
}

export const postmanEnvironmentImporter: Importer = {
  id: 'postman-environment',
  name: 'Postman Environment',
  canImport: isPostmanEnvironment,
  analyze: (input) => analysisOf('Postman Environment', run(input)),
  import: async (input) => run(input),
};
