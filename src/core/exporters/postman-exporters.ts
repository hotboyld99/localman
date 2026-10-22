import { serializeCollection, serializeEnvironment } from '../postman/serializer';
import { safeFileName, type Exporter } from './types';

export const postmanCollectionExporter: Exporter = {
  id: 'postman-collection-v2.1',
  name: 'Postman Collection v2.1',
  fileName: (data) => `${safeFileName(data.collections[0]?.collection.name ?? 'collection')}.postman_collection.json`,
  async export(data, options) {
    const bundle = data.collections[0];
    if (!bundle) throw new Error('Nothing to export');
    return JSON.stringify(serializeCollection(bundle, options), null, 2);
  },
};

export const postmanEnvironmentExporter: Exporter = {
  id: 'postman-environment',
  name: 'Postman Environment',
  fileName: (data) => `${safeFileName(data.environments[0]?.name ?? 'environment')}.postman_environment.json`,
  async export(data, options) {
    const env = data.environments[0];
    if (!env) throw new Error('Nothing to export');
    return JSON.stringify(serializeEnvironment(env, options), null, 2);
  },
};
