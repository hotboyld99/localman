/** "12.4 KB" style sizes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Indents XML for display; `<a>text</a>` stays on one line. Not a validator. */
export function formatXml(xml: string, indent = '  '): string {
  const lines: string[] = [];
  let depth = 0;
  let textAfterOpen = false;
  for (const [, tag, text] of xml.matchAll(/(<[^>]+>)|([^<]+)/g)) {
    if (text !== undefined) {
      const t = text.trim();
      if (!t) continue;
      if (lines.length) lines[lines.length - 1] += t;
      else lines.push(t);
      textAfterOpen = true;
      continue;
    }
    const t = tag as string;
    if (t.startsWith('</')) {
      depth = Math.max(0, depth - 1);
      if (textAfterOpen && lines.length) lines[lines.length - 1] += t;
      else lines.push(indent.repeat(depth) + t);
    } else {
      lines.push(indent.repeat(depth) + t);
      if (!/^<[?!]|\/>$/.test(t)) depth++;
    }
    textAfterOpen = false;
  }
  return lines.join('\n');
}

export interface ParsedCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: string;
}

/** Parses Set-Cookie header values; domain defaults to the response host. */
export function parseSetCookies(values: string[], requestHost: string): ParsedCookie[] {
  return values.map((header) => {
    const [pair = '', ...attrs] = header.split(';');
    const eq = pair.indexOf('=');
    const cookie: ParsedCookie = {
      name: (eq < 0 ? pair : pair.slice(0, eq)).trim(),
      value: eq < 0 ? '' : pair.slice(eq + 1).trim(),
      domain: requestHost,
      path: '/',
      expires: 'Session',
      httpOnly: false,
      secure: false,
      sameSite: '',
    };
    for (const attr of attrs) {
      const i = attr.indexOf('=');
      const k = (i < 0 ? attr : attr.slice(0, i)).trim().toLowerCase();
      const v = i < 0 ? '' : attr.slice(i + 1).trim();
      if (k === 'domain') cookie.domain = v.replace(/^\./, '');
      else if (k === 'path') cookie.path = v;
      else if (k === 'expires') cookie.expires = v;
      else if (k === 'max-age') cookie.expires = new Date(Date.now() + Number(v) * 1000).toUTCString();
      else if (k === 'httponly') cookie.httpOnly = true;
      else if (k === 'secure') cookie.secure = true;
      else if (k === 'samesite') cookie.sameSite = v;
    }
    return cookie;
  });
}
