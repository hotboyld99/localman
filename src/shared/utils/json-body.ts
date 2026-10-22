export type JsonResult = { ok: true; text: string } | { ok: false; error: string };

// Distinct markers: a variable that fills a whole string ("{{x}}") must keep its quotes on restore.
const IN_STRING = '__localman_var_';
const BARE = '__localman_raw_';

/**
 * Replaces `{{var}}` so the body parses as JSON: inside strings with a bare marker, outside strings
 * (e.g. `"id": {{user_id}}`) with a quoted marker. `restore` puts the originals back after formatting.
 */
function protectVariables(text: string): { json: string; restore(s: string): string } {
  const vars: string[] = [];
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === '{' && text[i + 1] === '{') {
      const end = text.indexOf('}}', i + 2);
      if (end > 0) {
        const n = vars.push(text.slice(i, end + 2)) - 1;
        out += inString ? `${IN_STRING}${n}__` : `"${BARE}${n}__"`;
        i = end + 1;
        continue;
      }
    }
    if (ch === '"') inString = !inString;
    else if (ch === '\\' && inString) {
      out += ch + (text[i + 1] ?? '');
      i++;
      continue;
    }
    out += ch;
  }
  const restore = (s: string) =>
    s
      .replace(new RegExp(`"${BARE}(\\d+)__"`, 'g'), (_m, n: string) => vars[Number(n)] ?? '')
      .replace(new RegExp(`${IN_STRING}(\\d+)__`, 'g'), (_m, n: string) => vars[Number(n)] ?? '');
  return { json: out, restore };
}

function transform(text: string, indent: number | undefined): JsonResult {
  if (!text.trim()) return { ok: true, text };
  const { json, restore } = protectVariables(text);
  try {
    return { ok: true, text: restore(JSON.stringify(JSON.parse(json), null, indent)) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export const formatJson = (text: string, indent = 2) => transform(text, indent);
export const minifyJson = (text: string) => transform(text, undefined);
export const validateJson = (text: string): JsonResult => {
  const r = transform(text, undefined);
  return r.ok ? { ok: true, text } : r;
};
