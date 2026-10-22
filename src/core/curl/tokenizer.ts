/**
 * Splits a shell command into arguments. Understands what "Copy as cURL" produces in browsers and
 * other tools: bash ('…', "…", $'…', backslash continuations), Windows CMD (^ escapes and ^
 * continuations) and PowerShell (backtick continuations).
 */
export function tokenize(input: string): string[] {
  let text = input.replace(/\r\n?/g, '\n');
  // PowerShell writes a quote inside '…' as ''.
  const powershell = /^\s*curl\.exe\b/i.test(text) || /`[ \t]*\n/.test(text);
  // Line continuations: bash "\", PowerShell "`", CMD "^".
  text = text.replace(/[\\`^][ \t]*\n/g, ' ');
  // CMD caret escapes (^" ^{ ^\ ...) as emitted by Chrome's "Copy as cURL (cmd)".
  if (/\^["{}\\&|<>%]/.test(text)) text = text.replace(/\^(.)/g, '$1');

  const out: string[] = [];
  let cur = '';
  let inToken = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      if (inToken) out.push(cur);
      cur = '';
      inToken = false;
      continue;
    }
    inToken = true;
    if (ch === "'") {
      for (i++; i < text.length; i++) {
        if (text[i] !== "'") cur += text[i];
        else if (powershell && text[i + 1] === "'") cur += text[++i];
        else break;
      }
    } else if (ch === '$' && text[i + 1] === "'") {
      i += 2;
      for (; i < text.length && text[i] !== "'"; i++) {
        if (text[i] === '\\' && i + 1 < text.length) {
          const e = text[++i] as string;
          cur += { n: '\n', t: '\t', r: '\r', '0': '\0' }[e] ?? e;
        } else cur += text[i];
      }
    } else if (ch === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\' && '"\\$`'.includes(text[i + 1] ?? '')) cur += text[++i];
        else cur += text[i];
      }
    } else if (ch === '\\' && i + 1 < text.length) {
      cur += text[++i];
    } else {
      cur += ch;
    }
  }
  if (inToken) out.push(cur);
  return out;
}
