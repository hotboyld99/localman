import { createReadStream, openAsBlob, statSync } from 'node:fs';
import { basename } from 'node:path';
import { FormData } from 'undici';
import type { HttpRequest, RawLanguage, RequestAuth } from '@shared/types/domain';
import { applyAuth } from './auth';
import type { ExecutableRequest } from './types';

const RAW_CONTENT_TYPE: Record<RawLanguage, string> = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
  javascript: 'application/javascript',
};

export class InvalidUrlError extends Error {
  readonly code = 'INVALID_URL';
}

/** Adds http:// when no scheme is given (like browsers and Postman) and validates the URL. */
export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new InvalidUrlError('URL is empty');
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new InvalidUrlError(`Invalid URL: ${trimmed}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InvalidUrlError(`Unsupported protocol ${url.protocol}`);
  }
  return url.toString();
}

export interface BuildOptions {
  userAgent: string;
  /** Auth after inheritance is resolved (never 'inherit'). */
  auth: RequestAuth;
}

/**
 * Converts a request whose variables are already resolved into a wire request.
 * The URL (which mirrors enabled params) is the source of truth for the query string.
 */
export function buildRequest(req: HttpRequest, opts: BuildOptions): ExecutableRequest {
  const headers: [string, string][] = req.headers
    .filter((h) => h.enabled && h.key.trim())
    // Multipart Content-Type must carry the generated boundary, so it is always set by FormData.
    .filter((h) => !(req.body.type === 'form-data' && h.key.trim().toLowerCase() === 'content-type'))
    .map((h) => [h.key.trim(), h.value]);
  const has = (name: string) => headers.some(([k]) => k.toLowerCase() === name);
  const url = normalizeUrl(applyAuth(opts.auth, req.url, headers));

  const out: ExecutableRequest = { method: req.method, url, headers };
  const body = req.body;
  const methodAllowsBody = req.method !== 'GET' && req.method !== 'HEAD';
  let contentType: string | undefined;

  if (body.type === 'raw' && (methodAllowsBody || body.content)) {
    contentType = RAW_CONTENT_TYPE[body.language];
    const content = body.content;
    out.body = () => content;
  } else if (body.type === 'urlencoded') {
    contentType = 'application/x-www-form-urlencoded';
    const pairs = body.fields.filter((f) => f.enabled && f.key).map((f): [string, string] => [f.key, f.value]);
    const encoded = new URLSearchParams(pairs).toString();
    out.body = () => encoded;
  } else if (body.type === 'form-data') {
    // FormData sets multipart Content-Type with its boundary. openAsBlob is file-backed:
    // parts are streamed from disk, never read fully into memory.
    const fields = body.fields.filter((f) => f.enabled && f.key);
    out.body = async () => {
      const form = new FormData();
      for (const f of fields) {
        if (f.kind === 'file') {
          const blob = await openAsBlob(f.value, f.contentType ? { type: f.contentType } : undefined);
          form.append(f.key, blob, basename(f.value));
        } else form.append(f.key, f.value);
      }
      return form;
    };
    // Validate file paths up front so a missing file is reported before connecting.
    for (const f of fields) if (f.kind === 'file') statSync(f.value);
  } else if (body.type === 'binary' && body.filePath) {
    contentType = 'application/octet-stream';
    const path = body.filePath;
    const size = statSync(path).size;
    if (!has('content-length')) headers.push(['Content-Length', String(size)]);
    out.body = () => createReadStream(path);
  }

  if (contentType && !has('content-type')) headers.push(['Content-Type', contentType]);
  if (!has('user-agent')) headers.push(['User-Agent', opts.userAgent]);
  if (!has('accept')) headers.push(['Accept', '*/*']);
  if (!has('accept-encoding')) headers.push(['Accept-Encoding', 'gzip, deflate, br']);
  return out;
}
