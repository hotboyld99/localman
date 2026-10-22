import type { ResolvedHttpRequest } from '@shared/types/domain';
import { minifyJson } from '@shared/utils/json-body';
import type { CodeGenerator } from './types';

type Shell = 'bash' | 'powershell' | 'cmd';

/** Quote one argument for the target shell. */
const QUOTE: Record<Shell, (s: string) => string> = {
  // 'it'\''s' — the only way to put ' inside single quotes in POSIX shells.
  bash: (s) => `'${s.replace(/'/g, `'\\''`)}'`,
  // PowerShell 7.3+ passes native arguments verbatim; '' escapes a single quote.
  powershell: (s) => `'${s.replace(/'/g, "''")}'`,
  // cmd: double quotes; curl's argument parser turns \" into ". % is expanded by cmd (see CODE_GENERATOR.md).
  cmd: (s) => `"${s.replace(/\\(?=")/g, '\\\\').replace(/"/g, '\\"')}"`,
};

const CONTINUATION: Record<Shell, string> = { bash: ' \\', powershell: ' `', cmd: ' ^' };
const PROGRAM: Record<Shell, string> = { bash: 'curl', powershell: 'curl.exe', cmd: 'curl' };

function build(req: ResolvedHttpRequest, shell: Shell, indent: string): string {
  const q = QUOTE[shell];
  const parts: string[] = [];
  const isHead = req.method === 'HEAD';
  if (isHead) parts.push('--head');
  else if (req.method !== 'GET' || req.body.type !== 'none') parts.push(`--request ${req.method}`);
  parts.push(`--url ${q(req.url)}`);
  for (const h of req.headers) parts.push(`--header ${q(`${h.key}: ${h.value}`)}`);

  const b = req.body;
  if (b.type === 'raw') {
    // cmd cannot hold a newline inside a quoted argument.
    let content = b.content;
    if (shell === 'cmd' && content.includes('\n')) {
      const min = b.language === 'json' ? minifyJson(content) : null;
      content = min?.ok ? min.text : content.replace(/\r?\n/g, ' ');
    }
    parts.push(`--data${content.startsWith('@') ? '-raw' : ''} ${q(content)}`);
  } else if (b.type === 'urlencoded') {
    // curl encodes only the value part; the name must already be encoded.
    for (const f of b.fields) parts.push(`--data-urlencode ${q(`${encodeURIComponent(f.key)}=${f.value}`)}`);
  } else if (b.type === 'form-data') {
    for (const f of b.fields) {
      // --form-string keeps leading @ or < in text values literal.
      if (f.kind === 'file') parts.push(`--form ${q(`${f.key}=@${f.value}${f.contentType ? `;type=${f.contentType}` : ''}`)}`);
      else parts.push(`--form${/^[@<]/.test(f.value) ? '-string' : ''} ${q(`${f.key}=${f.value}`)}`);
    }
  } else if (b.type === 'binary' && b.filePath) {
    parts.push(`--data-binary ${q(`@${b.filePath}`)}`);
  }
  return [PROGRAM[shell] + (parts.length ? ` ${parts[0]}` : ''), ...parts.slice(1).map((p) => indent + p)].join(`${CONTINUATION[shell]}\n`);
}

export const curlBashGenerator: CodeGenerator = {
  id: 'curl',
  name: 'cURL',
  language: 'shell',
  generate: (req, o) => build(req, 'bash', o.indent ?? '  '),
};

export const curlPowerShellGenerator: CodeGenerator = {
  id: 'curl-powershell',
  name: 'cURL (PowerShell)',
  language: 'powershell',
  generate: (req, o) => build(req, 'powershell', o.indent ?? '  '),
};

export const curlCmdGenerator: CodeGenerator = {
  id: 'curl-cmd',
  name: 'cURL (Windows CMD)',
  language: 'bat',
  generate: (req, o) => build(req, 'cmd', o.indent ?? '  '),
};
