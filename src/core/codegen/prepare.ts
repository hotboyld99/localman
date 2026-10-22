import type { HttpRequest, RawLanguage, RequestAuth, ResolvedHttpRequest } from '@shared/types/domain';
import { applyAuth } from '../http/auth';

const RAW_CONTENT_TYPE: Record<RawLanguage, string> = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
  javascript: 'application/javascript',
};

/**
 * Turns an editor request into what generators need: enabled headers only, auth applied
 * (inheritance already resolved by the caller), Content-Type made explicit for raw bodies,
 * disabled form fields removed.
 */
export function prepareForCodegen(req: HttpRequest, auth: RequestAuth): ResolvedHttpRequest {
  const pairs: [string, string][] = req.headers
    .filter((h) => h.enabled && h.key.trim())
    // As in the HTTP engine: multipart Content-Type (with boundary) comes from the runtime.
    .filter((h) => !(req.body.type === 'form-data' && h.key.trim().toLowerCase() === 'content-type'))
    .map((h) => [h.key.trim(), h.value]);
  const url = applyAuth(auth, req.url.trim(), pairs);
  const has = (name: string) => pairs.some(([k]) => k.toLowerCase() === name);
  const body = req.body;
  if (body.type === 'raw' && body.content && !has('content-type')) pairs.push(['Content-Type', RAW_CONTENT_TYPE[body.language]]);
  if (body.type === 'urlencoded' && !has('content-type')) pairs.push(['Content-Type', 'application/x-www-form-urlencoded']);
  return {
    method: req.method,
    url,
    headers: pairs.map(([key, value]) => ({ key, value })),
    body:
      body.type === 'form-data' || body.type === 'urlencoded'
        ? ({ ...body, fields: body.fields.filter((f) => f.enabled && f.key) } as typeof body)
        : body.type === 'raw' && !body.content
          ? { type: 'none' }
          : body,
  };
}
