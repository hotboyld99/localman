import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { fileName, headersExcept, jsonBody, lit, pythonLiteral } from './utils';

const SHORTCUTS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function dict(pairs: { key: string; value: string }[], ind: string): string {
  return `{\n${pairs.map((p) => `${ind}${lit.python(p.key)}: ${lit.python(p.value)}`).join(',\n')}\n}`;
}

/** Shared by requests and httpx; they differ in the module name and a few keyword names. */
function build(req: ResolvedHttpRequest, lib: 'requests' | 'httpx', ind: string): string {
  const lines: string[] = [`import ${lib}`, '', `url = ${lit.python(req.url)}`];
  const args = ['url'];
  const b = req.body;
  // For multipart the library writes Content-Type with the boundary.
  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  if (headers.length) {
    lines.push('', `headers = ${dict(headers, ind)}`);
    args.push('headers=headers');
  }

  const parsed = jsonBody(req);
  const closeFiles: string[] = [];
  if (parsed) {
    lines.push('', `payload = ${pythonLiteral(parsed.value, ind)}`);
    args.push('json=payload');
  } else if (b.type === 'raw') {
    lines.push('', `payload = ${lit.python(b.content)}`);
    args.push(lib === 'httpx' ? 'content=payload' : 'data=payload');
  } else if (b.type === 'urlencoded') {
    lines.push('', `payload = ${dict(b.fields, ind)}`);
    args.push('data=payload');
  } else if (b.type === 'form-data') {
    const text = b.fields.filter((f) => f.kind === 'text');
    const files = b.fields.filter((f) => f.kind === 'file');
    if (text.length) {
      lines.push('', `payload = ${dict(text, ind)}`);
      args.push('data=payload');
    }
    if (files.length) {
      const entries = files.map(
        (f) => `${ind}(${lit.python(f.key)}, (${lit.python(fileName(f.value))}, open(${lit.python(f.value)}, "rb")${f.contentType ? `, ${lit.python(f.contentType)}` : ''}))`,
      );
      lines.push('', `files = [\n${entries.join(',\n')}\n]`);
      args.push('files=files');
      closeFiles.push('for _, (_, f, *_) in files:', `${ind}f.close()`);
    }
  } else if (b.type === 'binary' && b.filePath) {
    lines.push('', `with open(${lit.python(b.filePath)}, "rb") as f:`, `${ind}payload = f.read()`);
    args.push(lib === 'httpx' ? 'content=payload' : 'data=payload');
  }

  // httpx.get/head/options/delete take no body; use httpx.request for those.
  const hasBody = args.some((a) => /^(json|data|content|files)=/.test(a));
  const generic = !SHORTCUTS.has(req.method) || (lib === 'httpx' && hasBody && ['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method));
  const call = generic
    ? `${lib}.request(\n${[lit.python(req.method), ...args].map((a) => ind + a).join(',\n')}\n)`
    : `${lib}.${req.method.toLowerCase()}(\n${args.map((a) => ind + a).join(',\n')}\n)`;
  lines.push('', `response = ${call}`, ...(closeFiles.length ? ['', ...closeFiles] : []), '', 'print(response.status_code)', 'print(response.text)');
  return lines.join('\n');
}

export const pythonRequestsGenerator: CodeGenerator = {
  id: 'python-requests',
  name: 'Python - Requests',
  language: 'python',
  generate: (req, o) => build(req, 'requests', o.indent ?? '    '),
};

export const pythonHttpxGenerator: CodeGenerator = {
  id: 'python-httpx',
  name: 'Python - HTTPX',
  language: 'python',
  generate: (req, o) => build(req, 'httpx', o.indent ?? '    '),
};
