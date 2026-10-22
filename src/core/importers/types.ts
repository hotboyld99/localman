import type { HttpRequest, Variable } from '@shared/types/domain';
import type { CollectionBundle, EnvironmentBundle } from '../types/bundle';

/** A collection ready to insert: fresh ids, folders parent-first, requests pointing at their folder. */
export type ImportedCollection = CollectionBundle;
export type ImportedEnvironment = EnvironmentBundle;

export interface ImportResult {
  collections: ImportedCollection[];
  environments: ImportedEnvironment[];
  /** Loose requests (e.g. from cURL); opened as unsaved tabs instead of being stored. */
  requests?: HttpRequest[];
  /** Backups only. */
  globals?: Variable[];
  settings?: unknown;
  warnings: string[];
}

export interface ImportAnalysis {
  /** Human-readable format, e.g. "Postman Collection v2.1". */
  format: string;
  names: string[];
  collections: number;
  folders: number;
  requests: number;
  variables: number;
  environments: number;
  warnings: string[];
}

/** One input format. `input` is parsed JSON (or raw text for text formats such as cURL). */
export interface Importer {
  id: string;
  name: string;
  canImport(input: unknown): boolean;
  analyze(input: unknown): ImportAnalysis;
  import(input: unknown): Promise<ImportResult>;
}

/** Summarizes a result; importers whose analysis equals a full parse use this. */
export function analysisOf(format: string, result: ImportResult): ImportAnalysis {
  return {
    format,
    names: [...result.collections.map((c) => c.collection.name), ...result.environments.map((e) => e.name)],
    collections: result.collections.length,
    folders: result.collections.reduce((n, c) => n + c.folders.length, 0),
    requests: result.collections.reduce((n, c) => n + c.requests.length, 0) + (result.requests?.length ?? 0),
    variables:
      result.collections.reduce((n, c) => n + c.collection.variables.length, 0) +
      result.environments.reduce((n, e) => n + e.variables.length, 0),
    environments: result.environments.length,
    warnings: result.warnings,
  };
}

/** Counts unsupported features so a big collection yields "example responses (120)", not 120 lines. */
export class WarningCollector {
  private readonly counts = new Map<string, number>();
  add(feature: string): void {
    this.counts.set(feature, (this.counts.get(feature) ?? 0) + 1);
  }
  list(): string[] {
    return [...this.counts].map(([f, n]) => `Unsupported Postman feature: ${f}${n > 1 ? ` (${n})` : ''}`);
  }
}
