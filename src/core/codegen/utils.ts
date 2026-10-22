import type { ResolvedHttpRequest } from '@shared/types/domain';

/**
 * String literals per language. All produce a double-quoted literal with escapes valid in that
 * language, except PHP and Dart which use single quotes (no interpolation surprises).
 */
const json = (s: string) => JSON.stringify(s);
export const lit = {
  js: json,
  python: json,
  go: json,
  java: json,
  csharp: json,
  swift: json,
  // "$x" / "${x}" interpolate in Kotlin and Ruby uses "#{x}".
  kotlin: (s: string) => json(s).replace(/\$/g, '\\$'),
  ruby: (s: string) => json(s).replace(/#(?=[{$@])/g, '\\#'),
  php: (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`,
  dart: (s: string) =>
    `'${s
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\$/g, '\\$')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t')}'`,
};

/** Parsed JSON body when the request has a valid JSON raw body (unresolved {{vars}} make it invalid). */
export function jsonBody(req: ResolvedHttpRequest): { value: unknown } | undefined {
  if (req.body.type !== 'raw' || req.body.language !== 'json') return undefined;
  try {
    return { value: JSON.parse(req.body.content) };
  } catch {
    return undefined;
  }
}

export function rawBody(req: ResolvedHttpRequest): string | undefined {
  return req.body.type === 'raw' ? req.body.content : undefined;
}

export const fileName = (path: string) => path.split(/[\\/]/).pop() || 'file';

export function header(req: ResolvedHttpRequest, name: string): string | undefined {
  return req.headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;
}

/** Headers minus the given names (case-insensitive). */
export function headersExcept(req: ResolvedHttpRequest, ...names: string[]) {
  const skip = names.map((n) => n.toLowerCase());
  return req.headers.filter((h) => !skip.includes(h.key.toLowerCase()));
}

/** Python literal for a JSON value (True/False/None). */
export function pythonLiteral(value: unknown, indent: string, depth = 0): string {
  const pad = indent.repeat(depth + 1);
  const end = indent.repeat(depth);
  if (value === null) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (typeof value === 'string') return lit.python(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return `[\n${value.map((v) => pad + pythonLiteral(v, indent, depth + 1)).join(',\n')}\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return '{}';
  return `{\n${entries.map(([k, v]) => `${pad}${lit.python(k)}: ${pythonLiteral(v, indent, depth + 1)}`).join(',\n')}\n${end}}`;
}

/** PHP short-array literal for a JSON value. Empty objects become (object)[] so json_encode keeps {}. */
export function phpLiteral(value: unknown, indent: string, depth = 0): string {
  const pad = indent.repeat(depth + 1);
  const end = indent.repeat(depth);
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return lit.php(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return `[\n${value.map((v) => pad + phpLiteral(v, indent, depth + 1)).join(',\n')}\n${end}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return '(object)[]';
  return `[\n${entries.map(([k, v]) => `${pad}${lit.php(k)} => ${phpLiteral(v, indent, depth + 1)}`).join(',\n')}\n${end}]`;
}

/** Indents every line of a block (used to nest multi-line literals). */
export function indentLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((l, i) => (i === 0 ? l : prefix + l))
    .join('\n');
}
