import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { curlBashGenerator, curlCmdGenerator, curlPowerShellGenerator } from '@core/codegen/curl';
import { prepareForCodegen } from '@core/codegen/prepare';
import { DEFAULT_OPTIONS } from '@core/codegen/types';
import { parseCurl } from '@core/curl/parser';
import { tokenize } from '@core/curl/tokenizer';
import type { HttpRequest, RequestAuth } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';

const pairs = (r: HttpRequest) => r.headers.map((h) => [h.key, h.value]);

describe('tokenizer', () => {
  it('handles bash quoting and continuations', () => {
    expect(tokenize(`curl -X POST \\\n  'https://x/a b' -H "A: \\"q\\"" -d $'line1\\nline2' it\\'s`)).toEqual([
      'curl', '-X', 'POST', 'https://x/a b', '-H', 'A: "q"', '-d', 'line1\nline2', "it's",
    ]);
    expect(tokenize(`curl 'it'\\''s'`)).toEqual(['curl', "it's"]);
  });

  it('handles Windows CMD carets and PowerShell backticks', () => {
    expect(tokenize('curl ^"https://x/y^" ^\n  -H ^"accept: */*^" ^\n  --data-raw ^"^{^\\^"a^\\^":1^}^"')).toEqual([
      'curl', 'https://x/y', '-H', 'accept: */*', '--data-raw', '{"a":1}',
    ]);
    expect(tokenize("curl.exe `\n  --url 'https://x' `\n  --header 'A: b'")).toEqual(['curl.exe', '--url', 'https://x', '--header', 'A: b']);
  });
});

describe('cURL import', () => {
  it('GET with query params', () => {
    const { request } = parseCurl("curl 'https://api.example.com/users?page=1&limit=20'");
    expect(request).toMatchObject({ method: 'GET', url: 'https://api.example.com/users?page=1&limit=20', body: { type: 'none' } });
    expect(request.params.map((p) => [p.key, p.value])).toEqual([['page', '1'], ['limit', '20']]);
  });

  it('POST JSON with headers and Bearer token (spec example)', () => {
    const { request } = parseCurl(`curl -X POST 
'https://api.example.com/login' 
-H 'Content-Type: application/json' 
-H 'Authorization: Bearer xxx' 
-d '{
  "username":"admin",
  "password":"123456"
}'`);
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.example.com/login');
    expect(pairs(request)).toEqual([['Content-Type', 'application/json'], ['Authorization', 'Bearer xxx']]);
    expect(request.body).toMatchObject({ type: 'raw', language: 'json' });
    expect(JSON.parse(request.body.type === 'raw' ? request.body.content : '')).toEqual({ username: 'admin', password: '123456' });
  });

  it('POST form (urlencoded), --data-urlencode and implicit POST', () => {
    const { request } = parseCurl("curl https://x/login -d 'user=admin&pass=a%20b' --data-urlencode 'note=hi there'");
    expect(request.method).toBe('POST');
    expect(request.body.type === 'urlencoded' && request.body.fields.map((f) => [f.key, f.value])).toEqual([
      ['user', 'admin'], ['pass', 'a b'], ['note', 'hi there'],
    ]);
  });

  it('Basic auth from -u', () => {
    expect(parseCurl('curl -u admin:123456 https://x').request.auth).toEqual({ type: 'basic', username: 'admin', password: '123456' });
  });

  it('multipart form with a file upload', () => {
    const { request } = parseCurl("curl -F name=John -F 'avatar=@/Users/user/avatar.png;type=image/png' https://x/upload");
    expect(request.method).toBe('POST');
    expect(request.body.type === 'form-data' && request.body.fields.map((f) => [f.key, f.kind, f.value, f.contentType])).toEqual([
      ['name', 'text', 'John', undefined],
      ['avatar', 'file', '/Users/user/avatar.png', 'image/png'],
    ]);
  });

  it('binary file body, flags, -G and short-option bundles', () => {
    expect(parseCurl('curl -XPUT --data-binary @/tmp/a.bin https://x').request).toMatchObject({ method: 'PUT', body: { type: 'binary', filePath: '/tmp/a.bin' } });
    const r = parseCurl("curl -sSLk --max-time 5 -G -d q=1 -A 'Bot/1' https://x/s").request;
    expect(r).toMatchObject({ method: 'GET', url: 'https://x/s?q=1', settings: { followRedirects: true, verifySsl: false, timeoutMs: 5000 } });
    expect(pairs(r)).toEqual([['User-Agent', 'Bot/1']]);
    expect(parseCurl('curl -I https://x').request.method).toBe('HEAD');
    expect(parseCurl("curl --json '{\"a\":1}' https://x").request).toMatchObject({ method: 'POST', body: { type: 'raw', language: 'json', content: '{"a":1}' } });
  });

  it('Chrome "Copy as cURL (cmd)" output', () => {
    const { request } = parseCurl('curl ^"https://x.dev/api^" ^\n  -H ^"content-type: application/json^" ^\n  --data-raw ^"^{^\\^"a^\\^":1^}^"');
    expect(request).toMatchObject({ method: 'POST', url: 'https://x.dev/api', body: { content: '{"a":1}' } });
  });

  it('reports problems', () => {
    expect(() => parseCurl('wget https://x')).toThrow(/Not a cURL command/);
    expect(() => parseCurl('curl -H "A: b"')).toThrow(/No URL/);
    expect(parseCurl('curl --proxy http://p:1 --frobnicate https://x').warnings).toEqual([
      'Proxy options are ignored (configure a proxy in Settings)',
      'Ignored unsupported option --frobnicate',
    ]);
  });
});

describe('cURL generation', () => {
  const sample = (auth: RequestAuth = { type: 'bearer', token: 'abc' }) =>
    prepareForCodegen(
      newRequest({
        method: 'POST',
        url: 'https://api.example.com/users',
        headers: [{ id: '1', key: 'X-Off', value: 'x', enabled: false }],
        body: { type: 'raw', language: 'json', content: '{\n  "name": "John\'s"\n}' },
      }),
      auth,
    );

  it('bash (spec format)', () => {
    expect(curlBashGenerator.generate(sample(), DEFAULT_OPTIONS)).toBe(
      [
        'curl --request POST \\',
        "  --url 'https://api.example.com/users' \\",
        "  --header 'Authorization: Bearer abc' \\",
        "  --header 'Content-Type: application/json' \\",
        "  --data '{",
        `  "name": "John'\\''s"`,
        "}'",
      ].join('\n'),
    );
  });

  it('PowerShell and CMD', () => {
    expect(curlPowerShellGenerator.generate(sample({ type: 'none' }), DEFAULT_OPTIONS)).toBe(
      ["curl.exe --request POST `", "  --url 'https://api.example.com/users' `", "  --header 'Content-Type: application/json' `", `  --data '{\n  "name": "John''s"\n}'`].join('\n'),
    );
    expect(curlCmdGenerator.generate(sample({ type: 'none' }), DEFAULT_OPTIONS)).toBe(
      ['curl --request POST ^', '  --url "https://api.example.com/users" ^', '  --header "Content-Type: application/json" ^', `  --data "{\\"name\\":\\"John's\\"}"`].join('\n'),
    );
  });

  it('form-data, urlencoded, binary and GET', () => {
    const gen = (r: Partial<HttpRequest>) => curlBashGenerator.generate(prepareForCodegen(newRequest(r), { type: 'none' }), DEFAULT_OPTIONS);
    expect(gen({ url: 'https://x' })).toBe("curl --url 'https://x'");
    expect(gen({ method: 'POST', url: 'https://x', body: { type: 'form-data', fields: [
      { id: '1', key: 'name', value: 'John', enabled: true, kind: 'text' },
      { id: '2', key: 'avatar', value: '/a.png', enabled: true, kind: 'file' },
      { id: '3', key: 'off', value: 'x', enabled: false, kind: 'text' },
    ] } })).toBe("curl --request POST \\\n  --url 'https://x' \\\n  --form 'name=John' \\\n  --form 'avatar=@/a.png'");
    expect(gen({ method: 'POST', url: 'https://x', body: { type: 'urlencoded', fields: [{ id: '1', key: 'q', value: 'a b', enabled: true }] } })).toContain("--data-urlencode 'q=a b'");
    expect(gen({ method: 'PUT', url: 'https://x', body: { type: 'binary', filePath: '/tmp/x.bin' } })).toContain("--data-binary '@/tmp/x.bin'");
  });

  it('round-trips: generate → import gives back the same request', () => {
    const src = newRequest({
      method: 'PATCH',
      url: "https://x/users/1?f=a'b",
      headers: [{ id: '1', key: 'Accept', value: 'application/json', enabled: true }],
      body: { type: 'raw', language: 'json', content: '{"a":"it\'s \\"q\\" $HOME"}' },
    });
    for (const g of [curlBashGenerator, curlPowerShellGenerator, curlCmdGenerator]) {
      const back = parseCurl(g.generate(prepareForCodegen(src, { type: 'basic', username: 'u', password: 'p' }), DEFAULT_OPTIONS)).request;
      expect(back, g.id).toMatchObject({ method: 'PATCH', url: src.url, body: { type: 'raw', content: '{"a":"it\'s \\"q\\" $HOME"}' } });
      expect(pairs(back), g.id).toContainEqual(['Authorization', 'Basic dTpw']);
    }
  });
});

describe('generated bash runs with the real curl binary', () => {
  let server: Server;
  let base: string;
  const seen: { method?: string; url?: string; headers: IncomingMessage['headers']; body: string }[] = [];
  const hasCurl = (() => {
    try {
      execFileSync('curl', ['--version']);
      return true;
    } catch {
      return false;
    }
  })();

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
      res.end('ok');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  // Async exec: a sync child would block the event loop this test server needs to answer.
  it.skipIf(!hasCurl)('sends the same method, headers and body', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'localman-curl-')), 'f.txt');
    writeFileSync(file, 'FILE');
    const cases: Partial<HttpRequest>[] = [
      { method: 'POST', url: `${base}/json?x=1`, body: { type: 'raw', language: 'json', content: '{\n  "q": "it\'s $HOME `x`"\n}' } },
      { method: 'POST', url: `${base}/form`, body: { type: 'form-data', fields: [{ id: '1', key: 'f', value: file, enabled: true, kind: 'file' }, { id: '2', key: 't', value: '@literal', enabled: true, kind: 'text' }] } },
      { method: 'POST', url: `${base}/enc`, body: { type: 'urlencoded', fields: [{ id: '1', key: 'a b', value: 'c&d', enabled: true }] } },
    ];
    for (const c of cases) {
      const cmd = curlBashGenerator.generate(prepareForCodegen(newRequest(c), { type: 'bearer', token: 'tok' }), DEFAULT_OPTIONS);
      await promisify(execFile)('bash', ['-c', `${cmd} --silent --show-error --max-time 5`]);
    }
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/json?x=1', body: '{\n  "q": "it\'s $HOME `x`"\n}' });
    expect(seen[0]?.headers).toMatchObject({ authorization: 'Bearer tok', 'content-type': 'application/json' });
    expect(seen[1]?.body).toContain('filename="f.txt"');
    expect(seen[1]?.body).toContain('FILE');
    expect(seen[1]?.body).toContain('@literal');
    expect(seen[2]?.body).toBe('a%20b=c%26d');
  });
});
