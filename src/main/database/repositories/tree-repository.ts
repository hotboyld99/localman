import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

export type NodeKind = 'collection' | 'folder' | 'request';
export interface Parent {
  collectionId: string;
  folderId: string | null;
}
export interface Sibling {
  kind: 'folder' | 'request';
  id: string;
  sortOrder: number;
}

const TABLE: Record<NodeKind, string> = { collection: 'collections', folder: 'folders', request: 'requests' };

/**
 * Structural queries shared by folders and requests: sibling ordering, subtree lookup,
 * soft delete/restore and moves. Folders and requests under one parent share one sort_order space.
 * Uses the raw connection (recursive CTEs, IN lists); it is the same connection drizzle transactions use.
 */
export class TreeRepository {
  constructor(private readonly raw: DatabaseSync) {}

  private run(sql: string, ...params: SQLInputValue[]): void {
    this.raw.prepare(sql).run(...params);
  }

  /** `IN (?, ?, ...)` for a list of ids. */
  private runIn(sql: string, ids: string[], ...params: SQLInputValue[]): void {
    this.run(sql.replace('(?ids)', `(${ids.map(() => '?').join(', ')})`), ...params, ...ids);
  }

  /** Folder id plus all nested folder ids (including soft-deleted ones), breadth-first. */
  folderSubtree(folderId: string): string[] {
    const rows = this.raw
      .prepare(
        `WITH RECURSIVE sub(id) AS (
           SELECT ? UNION ALL SELECT f.id FROM folders f JOIN sub ON f.parent_folder_id = sub.id
         ) SELECT id FROM sub`,
      )
      .all(folderId) as { id: string }[];
    return rows.map((r) => r.id);
  }

  siblings({ collectionId, folderId }: Parent): Sibling[] {
    return this.raw
      .prepare(
        `SELECT 'folder' AS kind, id, sort_order AS sortOrder FROM folders
           WHERE collection_id = ? AND parent_folder_id IS ? AND deleted_at IS NULL
         UNION ALL
         SELECT 'request', id, sort_order FROM requests
           WHERE collection_id = ? AND folder_id IS ? AND deleted_at IS NULL
         ORDER BY sortOrder`,
      )
      .all(collectionId, folderId, collectionId, folderId) as unknown as Sibling[];
  }

  nextSortOrder({ collectionId, folderId }: Parent): number {
    const row = this.raw
      .prepare(
        `SELECT max(m) AS max FROM (
           SELECT max(sort_order) AS m FROM folders
             WHERE collection_id = ? AND parent_folder_id IS ? AND deleted_at IS NULL
           UNION ALL
           SELECT max(sort_order) FROM requests WHERE collection_id = ? AND folder_id IS ? AND deleted_at IS NULL
         )`,
      )
      .get(collectionId, folderId, collectionId, folderId) as { max: number | null };
    return (row.max ?? -1) + 1;
  }

  writeOrder(list: Sibling[]): void {
    for (const [i, s] of list.entries()) this.run(`UPDATE ${TABLE[s.kind]} SET sort_order = ? WHERE id = ?`, i, s.id);
  }

  /** Marks the node and every live descendant with the same timestamp so restore can undo exactly this delete. */
  softDelete(kind: NodeKind, id: string, at: number): void {
    if (kind === 'request') {
      this.run('UPDATE requests SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL', at, id);
    } else if (kind === 'collection') {
      this.run('UPDATE collections SET deleted_at = ? WHERE id = ?', at, id);
      this.run('UPDATE folders SET deleted_at = ? WHERE collection_id = ? AND deleted_at IS NULL', at, id);
      this.run('UPDATE requests SET deleted_at = ? WHERE collection_id = ? AND deleted_at IS NULL', at, id);
    } else {
      const ids = this.folderSubtree(id);
      this.runIn('UPDATE folders SET deleted_at = ? WHERE deleted_at IS NULL AND id IN (?ids)', ids, at);
      this.runIn('UPDATE requests SET deleted_at = ? WHERE deleted_at IS NULL AND folder_id IN (?ids)', ids, at);
    }
  }

  /** Undoes softDelete: clears deleted_at on rows deleted together with the node. Returns false if nothing to restore. */
  restore(kind: NodeKind, id: string): boolean {
    const row = this.raw.prepare(`SELECT deleted_at AS at FROM ${TABLE[kind]} WHERE id = ?`).get(id) as
      | { at: number | null }
      | undefined;
    const at = row?.at;
    if (at == null) return false;
    if (kind === 'request') {
      this.run('UPDATE requests SET deleted_at = NULL WHERE id = ?', id);
    } else if (kind === 'collection') {
      this.run('UPDATE collections SET deleted_at = NULL WHERE id = ?', id);
      this.run('UPDATE folders SET deleted_at = NULL WHERE collection_id = ? AND deleted_at = ?', id, at);
      this.run('UPDATE requests SET deleted_at = NULL WHERE collection_id = ? AND deleted_at = ?', id, at);
    } else {
      const ids = this.folderSubtree(id);
      this.runIn('UPDATE folders SET deleted_at = NULL WHERE deleted_at = ? AND id IN (?ids)', ids, at);
      this.runIn('UPDATE requests SET deleted_at = NULL WHERE deleted_at = ? AND folder_id IN (?ids)', ids, at);
    }
    return true;
  }

  /** JSON columns shared by collections and folders. */
  getColumn(kind: 'collection' | 'folder', id: string, column: 'auth_config' | 'scripts'): string | undefined {
    const row = this.raw.prepare(`SELECT ${column} AS v FROM ${TABLE[kind]} WHERE id = ? AND deleted_at IS NULL`).get(id) as
      | { v: string }
      | undefined;
    return row?.v;
  }

  setColumn(kind: 'collection' | 'folder', id: string, column: 'auth_config' | 'scripts', json: string, now: number): void {
    this.run(`UPDATE ${TABLE[kind]} SET ${column} = ?, updated_at = ? WHERE id = ?`, json, now, id);
  }

  /** Permanently removes soft-deleted rows (FK cascades take children, headers, params). */
  purgeDeleted(): void {
    this.run('DELETE FROM requests WHERE deleted_at IS NOT NULL');
    this.run('DELETE FROM folders WHERE deleted_at IS NOT NULL');
    this.run('DELETE FROM collections WHERE deleted_at IS NOT NULL');
  }

  setParent(kind: 'folder' | 'request', id: string, parent: Parent, now: number): void {
    if (kind === 'request') {
      this.run(
        'UPDATE requests SET collection_id = ?, folder_id = ?, updated_at = ? WHERE id = ?',
        parent.collectionId,
        parent.folderId,
        now,
        id,
      );
      return;
    }
    const ids = this.folderSubtree(id);
    this.run('UPDATE folders SET parent_folder_id = ?, updated_at = ? WHERE id = ?', parent.folderId, now, id);
    // A folder moved across collections takes its whole subtree along.
    this.runIn('UPDATE folders SET collection_id = ? WHERE id IN (?ids)', ids, parent.collectionId);
    this.runIn('UPDATE requests SET collection_id = ? WHERE folder_id IN (?ids)', ids, parent.collectionId);
  }
}
