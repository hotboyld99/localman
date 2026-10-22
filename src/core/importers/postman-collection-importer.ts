import { isPostmanCollection, parsePostmanCollection, postmanVersion } from '../postman/parser';
import { analysisOf, WarningCollector, type Importer, type ImportResult } from './types';

// analyze() and import() on the same parsed object share one conversion (large exports are slow to convert twice).
const cache = new WeakMap<object, { format: string; result: ImportResult }>();

function run(input: unknown): { format: string; result: ImportResult } {
  if (!isPostmanCollection(input)) throw new Error('Not a Postman collection');
  const hit = cache.get(input);
  if (hit) return hit;
  const warn = new WarningCollector();
  const collection = parsePostmanCollection(input, warn);
  const warnings = warn.list();
  const out = { format: `Postman Collection ${postmanVersion(input)}`, result: { collections: [collection], environments: [], warnings } };
  cache.set(input, out);
  return out;
}

export const postmanCollectionImporter: Importer = {
  id: 'postman-collection',
  name: 'Postman Collection v2.0 / v2.1',
  canImport: isPostmanCollection,
  analyze: (input) => {
    const { format, result } = run(input);
    return analysisOf(format, result);
  },
  import: async (input) => run(input).result,
};
