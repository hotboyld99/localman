import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classifyRequestError } from '@core/http/errors';
import { executeRequest } from '@core/http/http-client';
import { buildRequest } from '@core/http/request-builder';
import { newRequest } from '@shared/utils/new-request';

const hasOpenssl = (() => {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasOpenssl)('HTTPS with a self-signed certificate', () => {
  let server: Server;
  let url: string;
  const dir = mkdtempSync(join(tmpdir(), 'localman-tls-'));
  const opts = { timeoutMs: 5000, followRedirects: true, maxRedirects: 5, inlineLimitBytes: 1 << 20, tempDir: dir };

  beforeAll(async () => {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    ], { stdio: 'ignore' });
    server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (_req, res) => res.end('secure'));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `https://localhost:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const send = (verifySsl: boolean) => executeRequest(buildRequest(newRequest({ url }), { userAgent: 't', auth: { type: 'none' } }), { ...opts, verifySsl });

  it('rejects the certificate when SSL verification is on', async () => {
    const err = await send(true).catch((e: unknown) => classifyRequestError(e, url));
    expect(err).toMatchObject({ code: 'TLS_ERROR', message: expect.stringContaining('SSL/TLS error while connecting to localhost') });
  });

  it('connects with verification off and times the TLS handshake', async () => {
    const res = await send(false);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ kind: 'text', text: 'secure' });
    expect(res.timings.tls).toBeTypeOf('number');
    expect(res.timings.tcp).toBeTypeOf('number');
  });
});

describe('classifyRequestError', () => {
  const err = (code: string, extra: object = {}) => Object.assign(new Error(`${code} happened`), { code }, extra);
  const url = 'https://api.example.com:8443/x';

  it.each([
    ['ENOTFOUND', 'DNS_ERROR', 'Could not resolve host api.example.com:8443.'],
    ['EAI_AGAIN', 'DNS_ERROR', 'Could not resolve host api.example.com:8443.'],
    ['ECONNREFUSED', 'CONNECTION_REFUSED', 'Could not connect to api.example.com:8443: connection refused.'],
    ['UND_ERR_CONNECT_TIMEOUT', 'CONNECTION_TIMEOUT', 'Could not connect to api.example.com:8443: connection timed out.'],
    ['REQUEST_TIMEOUT', 'REQUEST_TIMEOUT', 'Request to api.example.com:8443 timed out.'],
    ['UND_ERR_HEADERS_TIMEOUT', 'REQUEST_TIMEOUT', 'Request to api.example.com:8443 timed out.'],
    ['CERT_HAS_EXPIRED', 'TLS_ERROR', 'SSL/TLS error while connecting to api.example.com:8443.'],
    ['DEPTH_ZERO_SELF_SIGNED_CERT', 'TLS_ERROR', 'SSL/TLS error while connecting to api.example.com:8443.'],
    ['ECONNRESET', 'UNKNOWN_ERROR', 'Connection to api.example.com:8443 was closed unexpectedly.'],
    ['REQUEST_CANCELLED', 'REQUEST_CANCELLED', 'Request cancelled.'],
    ['WEIRD', 'UNKNOWN_ERROR', 'Request to api.example.com:8443 failed.'],
  ])('%s → %s', (code, expected, message) => {
    const e = classifyRequestError(err(code), url);
    expect(e).toMatchObject({ code: expected, message });
    expect(e.details).toContain(code);
  });

  it('reads codes from nested causes and reports missing files', () => {
    const nested = Object.assign(new Error('fetch failed'), { cause: err('ECONNREFUSED') });
    expect(classifyRequestError(nested, url).code).toBe('CONNECTION_REFUSED');
    expect(classifyRequestError(err('ENOENT', { path: '/nope.png' }), url)).toMatchObject({ code: 'VALIDATION_ERROR', message: 'File not found: /nope.png' });
    expect(classifyRequestError(err('INVALID_URL'), 'not a url').code).toBe('INVALID_URL');
  });
});
