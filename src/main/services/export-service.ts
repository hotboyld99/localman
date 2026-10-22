import { backupExporter } from '@core/exporters/backup';
import { postmanCollectionExporter, postmanEnvironmentExporter } from '@core/exporters/postman-exporters';
import type { Exporter } from '@core/exporters/types';
import type { WorkspaceData } from '@core/types/bundle';
import type { Id } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import type { EnvironmentService } from './environment-service';
import type { SettingsService } from './settings-service';
import type { WorkspaceService } from './workspace-service';

export interface ExportFile {
  fileName: string;
  contents: string | Buffer;
}

interface Deps {
  workspace: WorkspaceService;
  environments: EnvironmentService;
  settings: SettingsService;
  exportedUsing: string;
}

/** Builds export files from the DB. Writing them (Save dialog) is left to the IPC layer. */
export class ExportService {
  constructor(private readonly deps: Deps) {}

  private async render(exporter: Exporter, data: WorkspaceData, includeSecrets: boolean): Promise<ExportFile> {
    return {
      fileName: exporter.fileName(data),
      contents: await exporter.export(data, { includeSecrets: !!includeSecrets, exportedUsing: this.deps.exportedUsing }),
    };
  }

  async collection(collectionId: Id, includeSecrets: boolean): Promise<ExportFile> {
    const bundle = await this.deps.workspace.collectionBundle(collectionId);
    bundle.collection.variables = await this.deps.environments.collectionVariables(collectionId);
    return this.render(postmanCollectionExporter, { collections: [bundle], environments: [] }, includeSecrets);
  }

  /** Everything: collections (with variables), environments, globals and settings. */
  async backup(includeSecrets: boolean): Promise<ExportFile> {
    const tree = await this.deps.workspace.getTree();
    const collections = [];
    for (const c of tree.filter((n) => n.kind === 'collection')) {
      const bundle = await this.deps.workspace.collectionBundle(c.id);
      bundle.collection.variables = await this.deps.environments.collectionVariables(c.id);
      collections.push(bundle);
    }
    const environments = (await this.deps.environments.list()).map((e) => ({ name: e.name, variables: e.variables, isActive: e.isActive }));
    const data = { collections, environments, globals: await this.deps.environments.globals(), settings: await this.deps.settings.get() };
    return this.render(backupExporter, data, includeSecrets);
  }

  async environment(environmentId: Id, includeSecrets: boolean): Promise<ExportFile> {
    const env = (await this.deps.environments.list()).find((e) => e.id === environmentId);
    if (!env) throw { code: 'NOT_FOUND', message: 'Environment not found' } satisfies AppError;
    return this.render(postmanEnvironmentExporter, { collections: [], environments: [{ name: env.name, variables: env.variables }] }, includeSecrets);
  }
}
