import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { HistoryQuery } from '@shared/ipc/contract';
import type { HistoryEntry, HistorySummary, HttpMethod } from '@shared/types/domain';
import { parseJson } from '../json';

interface Row {
  id: string;
  method: string;
  url: string;
  status_code: number | null;
  duration_ms: number | null;
  created_at: number;
  request_snapshot?: string;
  response_metadata?: string | null;
}

const toSummary = (r: Row): HistorySummary => ({
  id: r.id,
  method: r.method as HttpMethod,
  url: r.url,
  statusCode: r.status_code,
  durationMs: r.duration_ms,
  createdAt: r.created_at,
});

/** Raw SQL: history is append-mostly and queried with dynamic filters. */
export class HistoryRepository {
  constructor(private readonly raw: DatabaseSync) {}

  insert(e: HistoryEntry): void {
    this.raw
      .prepare(
        `INSERT INTO history (id, method, url, status_code, duration_ms, request_snapshot, response_metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.id, e.method, e.url, e.statusCode, e.durationMs, JSON.stringify(e.request), JSON.stringify(e.responseMeta), e.createdAt);
  }

  list(q: HistoryQuery): HistorySummary[] {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    if (q.search?.trim()) {
      where.push(`url LIKE ? ESCAPE '\\'`);
      params.push(`%${q.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    }
    if (q.methods?.length) {
      where.push(`method IN (${q.methods.map(() => '?').join(', ')})`);
      params.push(...q.methods);
    }
    const sql = `SELECT id, method, url, status_code, duration_ms, created_at FROM history
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`;
    params.push(Math.min(Math.max(q.limit ?? 200, 1), 1000), Math.max(q.offset ?? 0, 0));
    return (this.raw.prepare(sql).all(...params) as unknown as Row[]).map(toSummary);
  }

  get(id: string): HistoryEntry | undefined {
    const r = this.raw.prepare('SELECT * FROM history WHERE id = ?').get(id) as Row | undefined;
    if (!r) return undefined;
    return {
      ...toSummary(r),
      request: JSON.parse(r.request_snapshot ?? '{}') as HistoryEntry['request'],
      responseMeta: parseJson(r.response_metadata, null),
    };
  }

  delete(id: string): void {
    this.raw.prepare('DELETE FROM history WHERE id = ?').run(id);
  }

  clear(): void {
    this.raw.exec('DELETE FROM history');
  }

  /** Keeps the newest `limit` entries. */
  prune(limit: number): void {
    this.raw
      .prepare('DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY created_at DESC, rowid DESC LIMIT ?)')
      .run(limit);
  }
}
