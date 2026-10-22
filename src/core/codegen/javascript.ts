import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, headersExcept, indentLines, jsonBody, lit } from './utils';

type Runtime = 'browser' | 'node';

/** Header object literal; Content-Type is dropped for multipart (the runtime sets the boundary). */
function headersObject(req: ResolvedHttpRequest, ind: string): string | undefined {
  const list = req.body.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  if (!list.length) return undefined;
  return `{\n${list.map((h) => `${ind}${lit.js(h.key)}: ${lit.js(h.value)}`).join(',\n')}\n}`;
}

/** Statements building the body (before the call) and the expression passed as body/data. */
function body(req: ResolvedHttpRequest, runtime: Runtime, ind: string, forAxios: boolean): { setup: string[]; expr?: string } {
  const b = req.body;
  if (b.type === 'raw') {
    const parsed = jsonBody(req);
    if (parsed) {
      const obj = JSON.stringify(parsed.value, null, ind);
      return { setup: [], expr: forAxios ? obj : `JSON.stringify(${obj})` };
    }
    return { setup: [], expr: lit.js(b.content) };
  }
  if (b.type === 'urlencoded') {
    const lines = b.fields.map((f) => `body.append(${lit.js(f.key)}, ${lit.js(f.value)});`);
    return { setup: ['const body = new URLSearchParams();', ...lines], expr: 'body' };
  }
  if (b.type === 'form-data') {
    const lines = b.fields.map((f) => {
      if (f.kind === 'text') return `form.append(${lit.js(f.key)}, ${lit.js(f.value)});`;
      return runtime === 'node'
        ? `form.append(${lit.js(f.key)}, await openAsBlob(${lit.js(f.value)}), ${lit.js(fileName(f.value))});`
        : `form.append(${lit.js(f.key)}, fileInput.files[0], ${lit.js(fileName(f.value))}); // ${f.value}`;
    });
    return { setup: ['const form = new FormData();', ...lines], expr: 'form' };
  }
  if (b.type === 'binary' && b.filePath) {
    return runtime === 'node'
      ? { setup: [], expr: `await openAsBlob(${lit.js(b.filePath)})` }
      : { setup: [`// Contents of ${b.filePath}`], expr: 'fileInput.files[0]' };
  }
  return { setup: [] };
}

const needsOpenAsBlob = (req: ResolvedHttpRequest) =>
  (req.body.type === 'form-data' && req.body.fields.some((f) => f.kind === 'file')) || (req.body.type === 'binary' && !!req.body.filePath);

function fetchCode(req: ResolvedHttpRequest, runtime: Runtime, ind: string): string {
  const { setup, expr } = body(req, runtime, ind, false);
  const headers = headersObject(req, ind);
  const opts = [`method: ${lit.js(req.method)}`];
  if (headers) opts.push(`headers: ${indentLines(headers, ind)}`);
  if (expr) opts.push(`body: ${indentLines(expr, ind)}`);
  return [
    ...(runtime === 'node' && needsOpenAsBlob(req) ? ["import { openAsBlob } from 'node:fs';", ''] : []),
    ...(setup.length ? [...setup, ''] : []),
    `const response = await fetch(${lit.js(req.url)}, {`,
    opts.map((o) => ind + o).join(',\n'),
    '});',
    '',
    'console.log(response.status);',
    'console.log(await response.text());',
  ].join('\n');
}

function axiosCode(req: ResolvedHttpRequest, runtime: Runtime, ind: string): string {
  const { setup, expr } = body(req, runtime, ind, true);
  const headers = headersObject(req, ind);
  const opts = [`method: ${lit.js(req.method.toLowerCase())}`, `url: ${lit.js(req.url)}`];
  if (headers) opts.push(`headers: ${indentLines(headers, ind)}`);
  if (expr) opts.push(`data: ${indentLines(expr, ind)}`);
  // Text responses stay text instead of being JSON-parsed by axios.
  opts.push(`responseType: 'text'`);
  return [
    "import axios from 'axios';",
    ...(runtime === 'node' && needsOpenAsBlob(req) ? ["import { openAsBlob } from 'node:fs';"] : []),
    '',
    ...(setup.length ? [...setup, ''] : []),
    'const response = await axios.request({',
    opts.map((o) => ind + o).join(',\n'),
    '});',
    '',
    'console.log(response.status);',
    'console.log(response.data);',
  ].join('\n');
}

export const javascriptFetchGenerator: CodeGenerator = {
  id: 'javascript-fetch',
  name: 'JavaScript - Fetch',
  language: 'javascript',
  generate: (req, o) => fetchCode(req, 'browser', o.indent ?? '  '),
};

export const nodeFetchGenerator: CodeGenerator = {
  id: 'nodejs-fetch',
  name: 'Node.js - Fetch',
  language: 'javascript',
  generate: (req, o) => fetchCode(req, 'node', o.indent ?? '  '),
};

export const javascriptAxiosGenerator: CodeGenerator = {
  id: 'javascript-axios',
  name: 'JavaScript - Axios',
  language: 'javascript',
  generate: (req, o) => axiosCode(req, 'browser', o.indent ?? '  '),
};

export const nodeAxiosGenerator: CodeGenerator = {
  id: 'nodejs-axios',
  name: 'Node.js - Axios',
  language: 'javascript',
  generate: (req, o) => axiosCode(req, 'node', o.indent ?? '  '),
};
