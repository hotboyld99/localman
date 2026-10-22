import type { AppError } from '@shared/types/errors';

/** Network/system error codes that Node and undici attach to errors (also on `cause`). */
function codeOf(err: unknown): string | undefined {
  let e: unknown = err;
  for (let depth = 0; e && depth < 4; depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Turns a low-level failure into a user-facing AppError: a short message, the host involved,
 * and the raw code/message in `details` (shown behind "Technical details").
 */
export function classifyRequestError(err: unknown, url: string): AppError {
  const code = codeOf(err) ?? '';
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* keep raw url */
  }
  const details = [code, messageOf(err)].filter(Boolean).join(': ');
  const make = (c: AppError['code'], message: string): AppError => ({ code: c, message, details });

  if (code === 'INVALID_URL' || code === 'ERR_INVALID_URL') return make('INVALID_URL', messageOf(err));
  if (code === 'REQUEST_CANCELLED') return make('REQUEST_CANCELLED', 'Request cancelled.');
  if (code === 'REQUEST_TIMEOUT' || code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT') {
    return make('REQUEST_TIMEOUT', `Request to ${host} timed out.`);
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_NODATA' || code === 'EAI_FAIL') {
    return make('DNS_ERROR', `Could not resolve host ${host}.`);
  }
  if (code === 'ECONNREFUSED') return make('CONNECTION_REFUSED', `Could not connect to ${host}: connection refused.`);
  if (code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
    return make('CONNECTION_TIMEOUT', `Could not connect to ${host}: connection timed out.`);
  }
  if (/^(CERT_|ERR_TLS_|ERR_SSL_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_|ERR_OSSL_)/.test(code) || code === 'EPROTO') {
    return make('TLS_ERROR', `SSL/TLS error while connecting to ${host}.`);
  }
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET' || code === 'EPIPE') {
    return make('UNKNOWN_ERROR', `Connection to ${host} was closed unexpectedly.`);
  }
  if (code === 'TOO_MANY_REDIRECTS') return make('UNKNOWN_ERROR', messageOf(err));
  if (code === 'ENOENT') return make('VALIDATION_ERROR', `File not found: ${(err as { path?: string }).path ?? ''}`);
  return make('UNKNOWN_ERROR', `Request to ${host} failed.`);
}
