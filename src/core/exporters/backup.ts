import type { Variable } from '@shared/types/domain';
import type { CollectionBundle } from '../types/bundle';
import type { Exporter } from './types';

export const BACKUP_FORMAT = 'localman-backup';
export const BACKUP_VERSION = 1;

const blankSecrets = (vars: Variable[]) => vars.map((v) => (v.isSecret ? { ...v, value: '' } : v));

/** Whole workspace (collections, environments, globals, settings) as one JSON file. */
export const backupExporter: Exporter = {
  id: 'localman-backup',
  name: 'Localman Backup',
  fileName: () => 'localman-backup.json',
  async export(data, options) {
    const secrets = options.includeSecrets;
    const strip = (c: CollectionBundle): CollectionBundle => ({ ...c, collection: { ...c.collection, variables: secrets ? c.collection.variables : blankSecrets(c.collection.variables) } });
    return JSON.stringify(
      {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        exportedUsing: options.exportedUsing,
        includesSecrets: secrets,
        collections: data.collections.map(strip),
        environments: data.environments.map((e) => ({ ...e, variables: secrets ? e.variables : blankSecrets(e.variables) })),
        globals: secrets ? (data.globals ?? []) : blankSecrets(data.globals ?? []),
        settings: data.settings ?? null,
      },
      null,
      2,
    );
  },
};
