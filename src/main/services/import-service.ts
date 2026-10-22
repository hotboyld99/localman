import type { ImportAnalysis } from '@core/importers/types';
import type { ImportProgress, ImportSource, ParsedImport } from '@core/importers/parse-source';
import type { HttpRequest, Id } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import type { EnvironmentService } from './environment-service';
import type { SettingsService } from './settings-service';
import type { WorkspaceService } from './workspace-service';

export type ParseFn = (source: ImportSource, onProgress: (p: ImportProgress) => void) => Promise<ParsedImport>;

interface Deps {
  workspace: WorkspaceService;
  environments: EnvironmentService;
  settings: SettingsService;
  /** Parses off the main thread in the app (worker); in-process in tests. */
  parse: ParseFn;
  emit(importId: string, progress: ImportProgress): void;
}

/** Import wizard backend: analyze (parse + preview counts) then run (write to DB). */
export class ImportService {
  private readonly pending = new Map<string, ParsedImport>();

  constructor(private readonly deps: Deps) {}

  async analyze(source: ImportSource): Promise<{ importId: string; analysis: ImportAnalysis }> {
    const importId = crypto.randomUUID();
    const parsed = await this.deps.parse(source, (p) => this.deps.emit(importId, p));
    this.pending.set(importId, parsed);
    return { importId, analysis: parsed.analysis };
  }

  /**
   * Writes an analyzed import. `replace` (backup restore) first deletes all collections, environments
   * and globals and applies the backup's settings; `merge` adds everything next to existing data.
   */
  async run(importId: string, mode: 'merge' | 'replace' = 'merge'): Promise<{ collectionIds: Id[]; environmentIds: Id[]; requests: HttpRequest[] }> {
    const parsed = this.pending.get(importId);
    if (!parsed) throw { code: 'NOT_FOUND', message: 'Import expired. Please select the file again.' } satisfies AppError;
    this.pending.delete(importId);
    const { collections, environments, globals, settings } = parsed.result;
    if (mode === 'replace') {
      this.deps.workspace.deleteAllCollections();
      this.deps.environments.deleteAll();
      if (settings) await this.deps.settings.update(settings);
    }
    const total = collections.reduce((n, c) => n + c.requests.length, 0);
    let done = 0;
    const collectionIds: Id[] = [];
    for (const c of collections) {
      const id = await this.deps.workspace.importCollection(c, (n) => this.deps.emit(importId, { phase: 'importing', done: done + n, total }));
      done += c.requests.length;
      collectionIds.push(id);
      if (c.collection.variables.length) await this.deps.environments.saveCollectionVariables(id, c.collection.variables);
    }
    const environmentIds: Id[] = [];
    for (const e of environments) {
      const id = await this.deps.environments.create(e.name, e.variables);
      environmentIds.push(id);
      if (mode === 'replace' && e.isActive) await this.deps.environments.setActive(id);
    }
    if (globals?.length) {
      // Merge keeps existing globals and only adds new keys.
      const current = mode === 'replace' ? [] : await this.deps.environments.globals();
      const keys = new Set(current.map((v) => v.key));
      await this.deps.environments.saveGlobals([...current, ...globals.filter((v) => !keys.has(v.key))]);
    }
    return { collectionIds, environmentIds, requests: parsed.result.requests ?? [] };
  }

  discard(importId: string): void {
    this.pending.delete(importId);
  }
}

