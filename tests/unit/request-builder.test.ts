import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRequest } from '@core/http/request-builder';
import { resolveRequest } from '@core/variables/variable-resolver';
import type { HttpRequest, RequestAuth } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';

const build = (r: Partial<HttpRequest>, auth: RequestAuth = { type: 'none' }) => buildRequest(newRequest(r), { userAgent: 'Localman/test', auth });
const header = (req: ReturnType<typeof build>, name: string) => req.headers.filter(([k]) => k.toLowerCase() === name).map(([, v]) => v);

describe('HTTP request builder', () => {
  it('adds default headers only when missing and keeps repeated headers', () => {
    const r = build({
      url: 'api.dev/x',
      headers: [
        { id: '1', key: 'Accept', value: 'application/json', enabled: true },
        { id: '2', key: 'X-Tag', value: 'a', enabled: true },
        { id: '3', key: 'X-Tag', value: 'b', enabled: true },
        { id: '4', key: '  ', value: 'blank key', enabled: true },
      ],
    });
    expect(r.url).toBe('http://api.dev/x');
    expect(header(r, 'accept')).toEqual(['application/json']);
    expect(header(r, 'x-tag')).toEqual(['a', 'b']);
    expect(header(r, 'user-agent')).toEqual(['Localman/test']);
    expect(header(r, 'accept-encoding')).toEqual(['gzip, deflate, br']);
    expect(r.headers.some(([k]) => !k.trim())).toBe(false);
  });

  it('sets Content-Type from the raw language unless the user did', () => {
    const xml = build({ method: 'POST', url: 'https://x', body: { type: 'raw', language: 'xml', content: '<a/>' } });
    expect(header(xml, 'content-type')).toEqual(['application/xml']);
    const custom = build({
      method: 'POST',
      url: 'https://x',
      headers: [{ id: '1', key: 'content-type', value: 'application/vnd.api+json', enabled: true }],
      body: { type: 'raw', language: 'json', content: '{}' },
    });
    expect(header(custom, 'content-type')).toEqual(['application/vnd.api+json']);
  });

  it('skips an empty raw body on GET but sends a non-empty one', () => {
    expect(build({ url: 'https://x', body: { type: 'raw', language: 'json', content: '' } }).body).toBeUndefined();
    expect(build({ url: 'https://x', body: { type: 'raw', language: 'text', content: 'q' } }).body?.()).toBe('q');
  });

  it('binary bodies get Content-Length and a stream; missing files fail early', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'localman-bin-')), 'b.bin');
    writeFileSync(file, Buffer.alloc(42));
    const r = build({ method: 'PUT', url: 'https://x', body: { type: 'binary', filePath: file } });
    expect(header(r, 'content-length')).toEqual(['42']);
    expect(() => build({ method: 'PUT', url: 'https://x', body: { type: 'binary', filePath: '/does/not/exist' } })).toThrow(/ENOENT/);
    expect(() =>
      build({ method: 'POST', url: 'https://x', body: { type: 'form-data', fields: [{ id: '1', key: 'f', value: '/nope', enabled: true, kind: 'file' }] } }),
    ).toThrow(/ENOENT/);
  });

  it('applies API key auth to the query string', () => {
    expect(build({ url: 'https://x/a?b=1' }, { type: 'apikey', key: 'key', value: 'v', addTo: 'query' }).url).toBe('https://x/a?b=1&key=v');
  });

  it('rejects invalid URLs', () => {
    expect(() => build({ url: '   ' })).toThrow(/empty/);
    expect(() => build({ url: 'http://' })).toThrow(/Invalid URL/);
    expect(() => build({ url: 'ws://x.dev' })).toThrow(/Unsupported protocol/);
  });
});

describe('variable resolution of every field', () => {
  it('resolves basic/apikey auth and urlencoded/form-data/binary bodies', () => {
    const scopes = { environment: { u: 'admin', p: 'secret', k: 'X-Key', v: 'abc', dir: '/tmp', name: 'John' } };
    const auth = (a: RequestAuth) => resolveRequest(newRequest({ auth: a }), scopes).request.auth;
    expect(auth({ type: 'basic', username: '{{u}}', password: '{{p}}' })).toEqual({ type: 'basic', username: 'admin', password: 'secret' });
    expect(auth({ type: 'apikey', key: '{{k}}', value: '{{v}}', addTo: 'header' })).toMatchObject({ key: 'X-Key', value: 'abc' });
    expect(auth({ type: 'none' })).toEqual({ type: 'none' });

    const body = (b: HttpRequest['body']) => resolveRequest(newRequest({ body: b }), scopes).request.body;
    expect(body({ type: 'urlencoded', fields: [{ id: '1', key: 'n', value: '{{name}}', enabled: true }] })).toMatchObject({ fields: [{ value: 'John' }] });
    expect(body({ type: 'form-data', fields: [{ id: '1', key: 'f', value: '{{dir}}/a.png', enabled: true, kind: 'file' }] })).toMatchObject({ fields: [{ value: '/tmp/a.png' }] });
    expect(body({ type: 'binary', filePath: '{{dir}}/b.bin' })).toEqual({ type: 'binary', filePath: '/tmp/b.bin' });
    expect(body({ type: 'none' })).toEqual({ type: 'none' });
  });
});
