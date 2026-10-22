import type { WorkspaceData } from '../types/bundle';

export interface ExportOptions {
  /** Secret variable values are blanked unless explicitly included. */
  includeSecrets: boolean;
  /** Written into exported files ("Localman/0.1.0"). */
  exportedUsing: string;
}

/** One output format. Returns file contents. */
export interface Exporter {
  id: string;
  name: string;
  /** Suggested file name for the data being exported. */
  fileName(data: WorkspaceData): string;
  export(data: WorkspaceData, options: ExportOptions): Promise<string | Buffer>;
}

/** File-name-safe version of a user-given name. */
export function safeFileName(name: string): string {
  const printable = [...name].map((c) => (c.charCodeAt(0) < 32 ? '_' : c)).join('');
  return printable.replace(/[\\/:*?"<>|]/g, '_').trim() || 'export';
}
