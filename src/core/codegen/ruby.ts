import type { ResolvedHttpRequest } from '@shared/types/domain';
import type { CodeGenerator } from './types';
import { headersExcept, lit } from './utils';

const CLASS: Record<string, string> = {
  GET: 'Get',
  POST: 'Post',
  PUT: 'Put',
  PATCH: 'Patch',
  DELETE: 'Delete',
  HEAD: 'Head',
  OPTIONS: 'Options',
};

function build(req: ResolvedHttpRequest, t: string): string {
  const b = req.body;
  const headers = b.type === 'form-data' ? headersExcept(req, 'content-type') : req.headers;
  const lines = [
    'require "uri"',
    'require "net/http"',
    '',
    `url = URI(${lit.ruby(req.url)})`,
    '',
    'http = Net::HTTP.new(url.host, url.port)',
    'http.use_ssl = url.scheme == "https"',
    '',
    `request = Net::HTTP::${CLASS[req.method] ?? 'Get'}.new(url)`,
    ...headers.map((h) => `request[${lit.ruby(h.key)}] = ${lit.ruby(h.value)}`),
  ];
  if (b.type === 'raw') lines.push(`request.body = ${lit.ruby(b.content)}`);
  else if (b.type === 'urlencoded') lines.push(`request.set_form_data(${b.fields.length ? `{\n${b.fields.map((f) => `${t}${lit.ruby(f.key)} => ${lit.ruby(f.value)}`).join(',\n')}\n}` : '{}'})`);
  else if (b.type === 'form-data') {
    const parts = b.fields.map((f) => (f.kind === 'file' ? `${t}[${lit.ruby(f.key)}, File.open(${lit.ruby(f.value)})]` : `${t}[${lit.ruby(f.key)}, ${lit.ruby(f.value)}]`));
    lines.push(`request.set_form([\n${parts.join(',\n')}\n], "multipart/form-data")`);
  } else if (b.type === 'binary' && b.filePath) lines.push(`request.body = File.binread(${lit.ruby(b.filePath)})`);
  lines.push('', 'response = http.request(request)', 'puts response.code', 'puts response.body');
  return lines.join('\n');
}

export const rubyNetHttpGenerator: CodeGenerator = {
  id: 'ruby-net-http',
  name: 'Ruby - Net::HTTP',
  language: 'ruby',
  generate: (req, o) => build(req, o.indent ?? '  '),
};
