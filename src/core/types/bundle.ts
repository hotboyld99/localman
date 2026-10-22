import type { Folder, HttpRequest, RequestAuth, RequestScripts, Variable } from '@shared/types/domain';

/**
 * A whole collection as plain data: what importers produce and exporters consume.
 * Folders are ordered parent-first; requests reference their folder by id.
 */
export interface CollectionBundle {
  collection: { id: string; name: string; description: string; auth: RequestAuth; scripts: RequestScripts; variables: Variable[] };
  folders: Pick<Folder, 'id' | 'parentFolderId' | 'name' | 'description' | 'auth' | 'scripts' | 'sortOrder'>[];
  requests: (HttpRequest & { collectionId: string })[];
}

export interface EnvironmentBundle {
  name: string;
  variables: Variable[];
  isActive?: boolean;
}

/** Input of exporters (spec: `export(data: WorkspaceData)`). Globals/settings are used by backups. */
export interface WorkspaceData {
  collections: CollectionBundle[];
  environments: EnvironmentBundle[];
  globals?: Variable[];
  settings?: unknown;
}
