/**
 * Path of the JSON value at `offset` in `text`, e.g. `data.users[0].id`.
 * Single forward scan; works on any valid JSON (formatted or not). Returns '' for the root.
 */
export function jsonPathAt(text: string, offset: number): string {
  type Frame = { kind: 'object'; key: string | null; expectKey: boolean } | { kind: 'array'; index: number };
  const stack: Frame[] = [];

  for (let i = 0; i < text.length && i <= offset; i++) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = stack.at(-1);
      // A string in key position names the current member.
      if (top?.kind === 'object' && top.expectKey) top.key = JSON.parse(text.slice(i, j + 1)) as string;
      if (offset <= j) break;
      i = j;
    } else if (ch === '{') {
      stack.push({ kind: 'object', key: null, expectKey: true });
    } else if (ch === '[') {
      stack.push({ kind: 'array', index: 0 });
    } else if (ch === '}' || ch === ']') {
      if (i === offset) break;
      stack.pop();
    } else if (ch === ':') {
      const top = stack.at(-1);
      if (top?.kind === 'object') top.expectKey = false;
    } else if (ch === ',') {
      const top = stack.at(-1);
      if (top?.kind === 'array') top.index++;
      else if (top?.kind === 'object') {
        top.expectKey = true;
        top.key = null;
      }
    }
  }

  let path = '';
  for (const f of stack) {
    if (f.kind === 'array') path += `[${f.index}]`;
    else if (f.key !== null) path += /^[A-Za-z_$][\w$]*$/.test(f.key) ? `${path ? '.' : ''}${f.key}` : `[${JSON.stringify(f.key)}]`;
  }
  return path;
}

/** Reads the value at a path produced by jsonPathAt. */
export function valueAtPath(root: unknown, path: string): unknown {
  const parts = path.match(/[A-Za-z_$][\w$]*|\[\d+\]|\["(?:[^"\\]|\\.)*"\]/g) ?? [];
  let cur = root;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object') return undefined;
    const key = p.startsWith('[') ? (p.startsWith('["') ? (JSON.parse(p.slice(1, -1)) as string) : Number(p.slice(1, -1))) : p;
    cur = (cur as Record<string | number, unknown>)[key];
  }
  return cur;
}
