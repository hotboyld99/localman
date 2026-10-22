import { parseCurl } from '../curl/parser';
import type { Importer, ImportResult } from './types';

const isCurl = (input: unknown): input is string => typeof input === 'string' && /^\s*curl(\.exe)?\s/i.test(input);

function run(input: unknown): ImportResult {
  if (!isCurl(input)) throw new Error('Not a cURL command');
  const { request, warnings } = parseCurl(input);
  return { collections: [], environments: [], requests: [request], warnings };
}

/** Text importer: a cURL command becomes one unsaved request (opened in a tab). */
export const curlImporter: Importer = {
  id: 'curl',
  name: 'cURL',
  canImport: isCurl,
  analyze: (input) => {
    const { request, warnings } = parseCurl(String(input));
    return { format: 'cURL', names: [request.name], collections: 0, folders: 0, requests: 1, variables: 0, environments: 0, warnings };
  },
  import: async (input) => run(input),
};
