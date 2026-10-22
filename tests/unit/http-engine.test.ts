import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyAuth, resolveInheritedAuth } from '@core/http/auth';
import { classifyRequestError } from '@core/http/errors';
import { executeRequest } from '@core/http/http-client';
import { buildRequest, normalizeUrl } from '@core/http/request-builder';
import type { ExecuteOptions } from '@core/http/types';
import type { HttpRequest, RequestAuth } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';

let server: Server;
let base: string;
const tempDir = mkdtempSync(join(tmpdir(), 'localman-http-'));
const opts: ExecuteOptions = { timeoutMs: 5000, followRedirects: true, maxRedirects: 10, verifySsl: true, inlineLimitBytes: 1024 * 1024, tempDir };

async function readAll(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const body = await readAll(req);
    const path = url.pathname;
    if (path === '/echo') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body: body.toString('latin1') }));
    } else if (path === '/gzip') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-encoding': 'gzip' });
      res.end(gzipSync('xin chào'));
    } else if (path.startsWith('/redirect/')) {
      const n = Number(path.split('/')[2]);
      res.writeHead(302, { location: n > 1 ? `/redirect/${n - 1}` : '/echo' });
      res.end();
    } else if (path === '/see-other') {
      res.writeHead(303, { location: '/echo' });
      res.end();
    } else if (path === '/slow') {
      setTimeout(() => res.end('late'), 1500);
    } else if (path === '/big') {
      res.setHeader('content-type', 'text/plain');
      res.end('x'.repeat(2 * 1024 * 1024));
    } else if (path === '/png') {
      res.setHeader('content-type', 'image/png');
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
    } else if (path === '/cookies') {
      res.setHeader('set-cookie', ['a=1; Path=/', 'b=2; HttpOnly']);
      res.end('ok');
    } else {
      res.statusCode = 404;
      res.end('not found');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const send = (req: Partial<HttpRequest>, auth: RequestAuth = { type: 'none' }, o: Partial<ExecuteOptions> = {}) =>
  executeRequest(buildRequest(newRequest(req), { userAgent: 'Localman/test', auth }), { ...opts, ...o });

const json = (r: Awaited<ReturnType<typeof send>>) => JSON.parse(r.body.kind === 'text' ? r.body.text : '{}');

describe('request builder', () => {
  it('normalizes URLs', () => {
    expect(normalizeUrl('api.dev/x?a=1')).toBe('http://api.dev/x?a=1');
    expect(() => normalizeUrl('')).toThrow(/empty/);
    expect(() => normalizeUrl('http://')).toThrow(/Invalid URL/);
    expect(() => normalizeUrl('ftp://x.dev')).toThrow(/Unsupported/);
  });

  it('resolves inherited auth from the nearest parent', () => {
    const bearer: RequestAuth = { type: 'bearer', token: 't' };
    expect(resolveInheritedAuth({ type: 'inherit' }, [{ type: 'inherit' }, bearer])).toEqual(bearer);
    expect(resolveInheritedAuth({ type: 'inherit' }, [])).toEqual({ type: 'none' });
    expect(resolveInheritedAuth({ type: 'none' }, [bearer])).toEqual({ type: 'none' });
  });

  it('applies auth without overriding an explicit Authorization header', () => {
    const headers: [string, string][] = [];
    applyAuth({ type: 'basic', username: 'admin', password: '123456' }, 'u', headers);
    expect(headers).toEqual([['Authorization', 'Basic YWRtaW46MTIzNDU2']]);
    const explicit: [string, string][] = [['authorization', 'Custom x']];
    applyAuth({ type: 'bearer', token: 't' }, 'u', explicit);
    expect(explicit).toHaveLength(1);
    expect(applyAuth({ type: 'apikey', key: 'api key', value: 'a&b', addTo: 'query' }, 'https://x/y?a=1#h', [])).toBe(
      'https://x/y?a=1&api%20key=a%26b#h',
    );
  });
});

describe('http engine', () => {
  it('sends JSON with default headers and records timings', async () => {
    const r = await send(
      { method: 'POST', url: `${base}/echo?page=1`, body: { type: 'raw', language: 'json', content: '{"a":1}' }, headers: [{ id: '1', key: 'X-Test', value: 'yes', enabled: true }, { id: '2', key: 'X-Off', value: 'no', enabled: false }] },
      { type: 'bearer', token: 'abc' },
    );
    const echo = json(r);
    expect(r.status).toBe(200);
    expect(echo).toMatchObject({ method: 'POST', url: '/echo?page=1', body: '{"a":1}' });
    expect(echo.headers).toMatchObject({ 'content-type': 'application/json', 'x-test': 'yes', authorization: 'Bearer abc', 'user-agent': 'Localman/test' });
    expect(echo.headers['x-off']).toBeUndefined();
    expect(r.timings.total).toBeGreaterThanOrEqual(0);
    expect(r.timings.dns).toBeTypeOf('number');
    expect(r.timings.tcp).toBeTypeOf('number');
    expect(r.timings.ttfb).toBeTypeOf('number');
  });

  it('encodes urlencoded bodies', async () => {
    const r = await send({
      method: 'POST',
      url: `${base}/echo`,
      body: { type: 'urlencoded', fields: [{ id: '1', key: 'q', value: 'a b&c', enabled: true }, { id: '2', key: 'x', value: '1', enabled: false }] },
    });
    expect(json(r)).toMatchObject({ body: 'q=a+b%26c', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  });

  it('streams multipart form-data with a file part', async () => {
    const file = join(tempDir, 'avatar.txt');
    writeFileSync(file, 'FILE-CONTENT');
    const r = await send({
      method: 'POST',
      url: `${base}/echo`,
      // A manual multipart Content-Type without boundary must not break the request.
      headers: [{ id: 'h', key: 'Content-Type', value: 'multipart/form-data', enabled: true }],
      body: {
        type: 'form-data',
        fields: [
          { id: '1', key: 'name', value: 'John', enabled: true, kind: 'text' },
          { id: '2', key: 'avatar', value: file, enabled: true, kind: 'file' },
        ],
      },
    });
    const echo = json(r);
    expect(echo.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
    expect(echo.body).toContain('name="avatar"; filename="avatar.txt"');
    expect(echo.body).toContain('FILE-CONTENT');
    expect(echo.body).toContain('John');
  });

  it('sends a binary file body', async () => {
    const file = join(tempDir, 'data.bin');
    writeFileSync(file, Buffer.from([1, 2, 3, 250]));
    const r = await send({ method: 'PUT', url: `${base}/echo`, body: { type: 'binary', filePath: file } });
    expect(json(r)).toMatchObject({ body: '\u0001\u0002\u0003ú', headers: { 'content-length': '4', 'content-type': 'application/octet-stream' } });
  });

  it('decompresses gzip and decodes the charset', async () => {
    const r = await send({ url: `${base}/gzip` });
    expect(r.body).toEqual({ kind: 'text', text: 'xin chào' });
  });

  it('follows redirects and records hops; 303 switches to GET', async () => {
    const r = await send({ url: `${base}/redirect/3` });
    expect(r.redirects.map((u) => new URL(u).pathname)).toEqual(['/redirect/2', '/redirect/1', '/echo']);
    const post = await send({ method: 'POST', url: `${base}/see-other`, body: { type: 'raw', language: 'text', content: 'x' } });
    expect(json(post)).toMatchObject({ method: 'GET', body: '' });
    const noFollow = await send({ url: `${base}/redirect/1` }, undefined, { followRedirects: false });
    expect(noFollow.status).toBe(302);
    await expect(send({ url: `${base}/redirect/5` }, undefined, { maxRedirects: 2 })).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });
  });

  it('keeps repeated response headers', async () => {
    const r = await send({ url: `${base}/cookies` });
    expect(r.headers.filter(([k]) => k === 'set-cookie').map(([, v]) => v)).toEqual(['a=1; Path=/', 'b=2; HttpOnly']);
  });

  it('writes large and binary bodies to temp files', async () => {
    const big = await send({ url: `${base}/big` });
    expect(big.body).toMatchObject({ kind: 'file', binary: false });
    expect(big.sizeBytes).toBe(2 * 1024 * 1024);
    const png = await send({ url: `${base}/png` });
    expect(png.body).toMatchObject({ kind: 'file', binary: true });
    if (png.body.kind === 'file') expect(readFileSync(png.body.path)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  });

  it('times out and can be cancelled', async () => {
    await expect(send({ url: `${base}/slow` }, undefined, { timeoutMs: 200 })).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    await expect(send({ url: `${base}/slow` }, undefined, { signal: controller.signal })).rejects.toMatchObject({ code: 'REQUEST_CANCELLED' });
  });

  it('classifies connection failures', async () => {
    const refused = await send({ url: 'http://127.0.0.1:1/x' }).catch((e: unknown) => classifyRequestError(e, 'http://127.0.0.1:1/x'));
    expect(refused).toMatchObject({ code: 'CONNECTION_REFUSED', message: 'Could not connect to 127.0.0.1:1: connection refused.' });
    const dns = await send({ url: 'http://does-not-exist.invalid/' }).catch((e: unknown) => classifyRequestError(e, 'http://does-not-exist.invalid/'));
    expect(dns).toMatchObject({ code: 'DNS_ERROR' });
    expect((dns as { details?: string }).details).toMatch(/ENOTFOUND|EAI_AGAIN/);
  });
});
