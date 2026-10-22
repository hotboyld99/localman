import type { Readable } from 'node:stream';
import type { FormData } from 'undici';
import type { ResponseTimings } from '@shared/types/domain';

export type BodySource = string | Buffer | Readable | FormData;

/** A request ready for the wire: variables resolved, auth applied, body materialized lazily. */
export interface ExecutableRequest {
  method: string;
  url: string;
  /** Pairs, not a record: HTTP allows repeated header names. */
  headers: [string, string][];
  /** Factory so redirects (307/308) can resend the body; streams can only be read once. */
  body?: () => BodySource | Promise<BodySource>;
}

export interface ExecuteOptions {
  timeoutMs: number;
  followRedirects: boolean;
  maxRedirects: number;
  verifySsl: boolean;
  /** Bodies larger than this, or binary ones, are written to `tempDir` instead of kept in memory. */
  inlineLimitBytes: number;
  tempDir: string;
  signal?: AbortSignal;
}

export type ResponseBody =
  | { kind: 'text'; text: string }
  | { kind: 'file'; tempId: string; path: string; binary: boolean };

export interface ExecutedResponse {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ResponseBody;
  contentType: string;
  sizeBytes: number;
  timings: ResponseTimings;
  /** URLs followed, in order (excluding the original). */
  redirects: string[];
  /** Final request as sent, for the console. */
  sent: { method: string; url: string; headers: [string, string][] };
}
