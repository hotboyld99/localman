import { Agent, request as undiciRequest } from 'undici';
import { decodeStream, readBody } from './response-parser';
import { TimingCollector, timedConnector } from './request-timing';
import type { ExecutableRequest, ExecuteOptions, ExecutedResponse } from './types';

export class RequestTimeoutError extends Error {
  readonly code = 'REQUEST_TIMEOUT';
}
export class RequestCancelledError extends Error {
  readonly code = 'REQUEST_CANCELLED';
}
export class TooManyRedirectsError extends Error {
  readonly code = 'TOO_MANY_REDIRECTS';
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

function headerPairs(raw: Record<string, string | string[] | undefined>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) for (const x of v) out.push([k, x]);
    else if (v !== undefined) out.push([k, v]);
  }
  return out;
}

const first = (headers: [string, string][], name: string) => headers.find(([k]) => k.toLowerCase() === name)?.[1];

/**
 * Sends a request with manual redirect handling (to record hops), a whole-request timeout and
 * cancellation via `opts.signal`. Each call uses its own connection pool so timings are per request.
 */
export async function executeRequest(req: ExecutableRequest, opts: ExecuteOptions): Promise<ExecutedResponse> {
  const timing = new TimingCollector();
  const agent = new Agent({
    connect: timedConnector(timing, { rejectUnauthorized: opts.verifySsl, connectTimeoutMs: Math.min(opts.timeoutMs, 30_000) }),
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new RequestTimeoutError(`Request timed out after ${opts.timeoutMs} ms`)), opts.timeoutMs);
  const onCancel = () => controller.abort(new RequestCancelledError('Request cancelled'));
  if (opts.signal?.aborted) onCancel();
  opts.signal?.addEventListener('abort', onCancel, { once: true });

  try {
    let { method, url } = req;
    let headers = req.headers;
    let makeBody = req.body;
    const redirects: string[] = [];

    for (;;) {
      const res = await undiciRequest(url, {
        method,
        headers: headers.flat(),
        body: makeBody ? await makeBody() : undefined,
        dispatcher: agent,
        signal: controller.signal,
        headersTimeout: 0,
        bodyTimeout: 0,
      });
      const resHeaders = headerPairs(res.headers);
      const location = first(resHeaders, 'location');

      if (opts.followRedirects && REDIRECT.has(res.statusCode) && location) {
        await res.body.dump();
        if (redirects.length >= opts.maxRedirects) throw new TooManyRedirectsError(`Exceeded ${opts.maxRedirects} redirects`);
        const next = new URL(location, url);
        const crossOrigin = next.origin !== new URL(url).origin;
        url = next.toString();
        redirects.push(url);
        // 303 (and 301/302 for non-GET, as browsers do) switch to GET without a body.
        if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method !== 'GET' && method !== 'HEAD')) {
          method = 'GET';
          makeBody = undefined;
          headers = headers.filter(([k]) => !/^content-(type|length)$/i.test(k));
        }
        // Never leak credentials to another origin.
        if (crossOrigin) headers = headers.filter(([k]) => !/^(authorization|cookie)$/i.test(k));
        continue;
      }

      timing.recordHeaders();
      const contentType = first(resHeaders, 'content-type') ?? '';
      const decoded = decodeStream(res.body, first(resHeaders, 'content-encoding'));
      const { body, sizeBytes } = await readBody(decoded, contentType, opts);
      return {
        status: res.statusCode,
        statusText: res.statusText ?? '',
        headers: resHeaders,
        body,
        contentType,
        sizeBytes,
        timings: timing.finish(),
        redirects,
        sent: { method, url, headers },
      };
    }
  } catch (err) {
    // An abort surfaces as a generic AbortError; report why we aborted instead.
    throw controller.signal.aborted ? (controller.signal.reason as Error) : err;
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener('abort', onCancel);
    void agent.close().catch(() => undefined);
  }
}
