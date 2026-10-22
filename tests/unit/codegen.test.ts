import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareForCodegen } from '@core/codegen/prepare';
import { findGenerator, generators } from '@core/codegen/registry';
import { DEFAULT_OPTIONS } from '@core/codegen/types';
import type { HttpRequest, RequestAuth } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';

const kv = (key: string, value: string) => ({ id: key, key, value, enabled: true });
const TRICKY = `it's "quoted" \\ $HOME \`tick\` #{x} \${y} \\(z) é 🚀`;

const SAMPLES: Record<string, { request: Partial<HttpRequest>; auth?: RequestAuth }> = {
  'get-query-bearer': {
    request: { method: 'GET', url: 'https://api.example.com/users?page=1&q=a%20b', headers: [kv('Accept', 'application/json')] },
    auth: { type: 'bearer', token: 'abc' },
  },
  'post-json': {
    request: { method: 'POST', url: 'https://api.example.com/users', body: { type: 'raw', language: 'json', content: '{\n  "name": "John",\n  "tags": ["a", true, null, 1.5],\n  "meta": {}\n}' } },
    auth: { type: 'bearer', token: 'abc' },
  },
  'post-tricky-text': {
    request: {
      method: 'POST',
      url: 'https://api.example.com/echo',
      headers: [kv('X-Tricky', TRICKY)],
      body: { type: 'raw', language: 'json', content: `{"id": {{user_id}}, "note": "${TRICKY.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"}\nline2` },
    },
  },
  'form-data': {
    request: {
      method: 'POST',
      url: 'https://api.example.com/avatar',
      headers: [kv('Content-Type', 'multipart/form-data')],
      body: {
        type: 'form-data',
        fields: [
          { id: '1', key: 'name', value: 'John', enabled: true, kind: 'text' },
          { id: '2', key: 'avatar', value: '/Users/user/avatar.png', enabled: true, kind: 'file' },
          { id: '3', key: 'off', value: 'x', enabled: false, kind: 'text' },
        ],
      },
    },
    auth: { type: 'basic', username: 'admin', password: 'p@ss' },
  },
  urlencoded: {
    request: { method: 'POST', url: 'https://api.example.com/login', body: { type: 'urlencoded', fields: [kv('username', 'admin'), kv('pass word', 'a&b=c')] } },
  },
  binary: { request: { method: 'PUT', url: 'https://api.example.com/blob', body: { type: 'binary', filePath: '/tmp/data.bin' } } },
  head: { request: { method: 'HEAD', url: 'https://api.example.com/health' }, auth: { type: 'apikey', key: 'api_key', value: 'k', addTo: 'query' } },
  'delete-host-header': { request: { method: 'DELETE', url: 'http://localhost:8080/items/1', headers: [kv('Host', 'example.com'), kv('X-Id', '1')] } },
};

const generate = (id: string, name: string) => {
  const s = SAMPLES[name]!;
  return findGenerator(id)!.generate(prepareForCodegen(newRequest(s.request), s.auth ?? { type: 'none' }), DEFAULT_OPTIONS);
};

describe('code generators', () => {
  it('registers every language of the spec', () => {
    expect(generators.map((g) => g.name)).toEqual([
      'cURL', 'cURL (PowerShell)', 'cURL (Windows CMD)',
      'JavaScript - Fetch', 'JavaScript - Axios', 'Node.js - Fetch', 'Node.js - Axios',
      'Python - Requests', 'Python - HTTPX', 'PHP - cURL', 'PHP - Guzzle',
      'Java - OkHttp', 'Java - HttpClient', 'C# - HttpClient', 'Go - net/http',
      'Ruby - Net::HTTP', 'Swift - URLSession', 'Dart - http', 'Kotlin - OkHttp',
    ]);
  });

  it('Python Requests matches the documented format', () => {
    expect(generate('python-requests', 'post-json').split('\n').slice(0, 14)).toEqual([
      'import requests', '', 'url = "https://api.example.com/users"', '', 'headers = {',
      '    "Authorization": "Bearer abc",', '    "Content-Type": "application/json"', '}', '',
      'payload = {', '    "name": "John",', '    "tags": [', '        "a",', '        True,',
    ]);
    expect(generate('python-requests', 'post-json')).toContain('response = requests.post(\n    url,\n    headers=headers,\n    json=payload\n)');
  });

  it('PHP cURL matches the documented format', () => {
    expect(generate('php-curl', 'post-json')).toBe(
      [
        '<?php', '', '$ch = curl_init();', '', 'curl_setopt_array($ch, [',
        "    CURLOPT_URL => 'https://api.example.com/users',",
        '    CURLOPT_RETURNTRANSFER => true,',
        "    CURLOPT_CUSTOMREQUEST => 'POST',",
        '    CURLOPT_HTTPHEADER => [',
        "        'Authorization: Bearer abc',",
        "        'Content-Type: application/json'",
        '    ],',
        '    CURLOPT_POSTFIELDS => json_encode([',
        "        'name' => 'John',",
        "        'tags' => [", "            'a',", '            true,', '            null,', '            1.5', '        ],',
        "        'meta' => (object)[]",
        '    ])',
        ']);', '', '$response = curl_exec($ch);', '', 'curl_close($ch);', '', 'echo $response;',
      ].join('\n'),
    );
  });

  it('keeps {{variables}} literally and drops multipart Content-Type', () => {
    expect(generate('javascript-fetch', 'post-tricky-text')).toContain('{{user_id}}');
    // A Content-Type header line for multipart must carry a boundary (or not be set at all).
    for (const g of generators) {
      for (const line of generate(g.id, 'form-data').split('\n')) {
        expect(line, g.id).not.toMatch(/content-type.*multipart\/form-data(?!; boundary)/i);
      }
    }
  });

  for (const g of generators) {
    it(`${g.id} snapshots`, () => {
      for (const name of Object.keys(SAMPLES)) expect(generate(g.id, name)).toMatchSnapshot(name);
    });
  }
});

/** Syntax/compile checks with toolchains found on this machine; missing ones are skipped. */
const has = (cmd: string, args: string[] = ['--version']) => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore', timeout: 20_000 });
    return true;
  } catch {
    return false;
  }
};

const root = mkdtempSync(join(tmpdir(), 'localman-codegen-'));
function check(id: string, file: string, run: (path: string, dir: string) => void) {
  for (const name of Object.keys(SAMPLES)) {
    const dir = join(root, id, name);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, file);
    writeFileSync(path, generate(id, name));
    try {
      run(path, dir);
    } catch (err) {
      const e = err as { stdout?: Buffer; stderr?: Buffer; message: string };
      throw new Error(`${id} / ${name}:\n${e.stderr?.toString() || e.stdout?.toString() || e.message}\n---\n${generate(id, name)}`, { cause: err });
    }
  }
}
const sh = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, stdio: 'pipe', timeout: 120_000 });

describe('generated code compiles / parses', () => {
  it.skipIf(!has('bash'))('cURL bash', () => check('curl', 'run.sh', (p) => sh('bash', ['-n', p])));
  it.skipIf(!has('node'))('JavaScript', () => {
    for (const id of ['javascript-fetch', 'javascript-axios', 'nodejs-fetch', 'nodejs-axios']) check(id, 'main.mjs', (p) => sh('node', ['--check', p]));
  });
  it.skipIf(!has('python3'))('Python', () => {
    for (const id of ['python-requests', 'python-httpx']) check(id, 'main.py', (p) => sh('python3', ['-m', 'py_compile', p]));
  });
  it.skipIf(!has('php', ['-v']))('PHP', () => {
    for (const id of ['php-curl', 'php-guzzle']) check(id, 'main.php', (p) => sh('php', ['-l', p]));
  });
  it.skipIf(!has('go', ['version']))('Go (full compile: catches unused imports)', () => {
    check('go-http', 'main.go', (p, dir) => sh('go', ['vet', p], dir));
  }, 300_000);
  it.skipIf(!has('javac', ['-version']))('Java HttpClient (full compile)', () => {
    check('java-httpclient', 'Main.java', (p, dir) => sh('javac', ['-d', dir, p]));
  }, 300_000);
  it.skipIf(!has('csc', ['-help']))('C# (full compile)', () => {
    check('csharp-httpclient', 'Program.cs', (p, dir) => sh('csc', ['-nologo', '-langversion:9', `-out:${join(dir, 'p.exe')}`, '-r:System.Net.Http.dll', p]));
  }, 300_000);
  it.skipIf(!has('ruby', ['-v']))('Ruby', () => check('ruby-net-http', 'main.rb', (p) => sh('ruby', ['-c', p])));
  it.skipIf(!has('swiftc', ['-version']))('Swift', () => check('swift-urlsession', 'main.swift', (p) => sh('swiftc', ['-parse', p])), 300_000);
});
