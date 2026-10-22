import type { KeyValue } from '../types/domain';

/** Splits "base?query#hash". Query and hash exclude their leading "?" / "#". */
function splitUrl(url: string): { base: string; query: string | null; hash: string | null } {
  const hashAt = url.indexOf('#');
  const hash = hashAt >= 0 ? url.slice(hashAt + 1) : null;
  const rest = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const qAt = rest.indexOf('?');
  return qAt >= 0 ? { base: rest.slice(0, qAt), query: rest.slice(qAt + 1), hash } : { base: rest, query: null, hash };
}

/**
 * Query params exactly as written in the URL (no percent-decoding), so `{{vars}}`
 * and encoded values round-trip unchanged.
 */
export function parseQuery(url: string): { key: string; value: string }[] {
  const { query } = splitUrl(url);
  if (!query) return [];
  return query
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const eq = part.indexOf('=');
      return eq >= 0 ? { key: part.slice(0, eq), value: part.slice(eq + 1) } : { key: part, value: '' };
    });
}

/** Rebuilds the URL's query string from the enabled params, keeping base and #hash. */
export function urlWithParams(url: string, params: KeyValue[]): string {
  const { base, hash } = splitUrl(url);
  const query = params
    .filter((p) => p.enabled && (p.key || p.value))
    .map((p) => (p.value === '' ? p.key : `${p.key}=${p.value}`))
    .join('&');
  return `${base}${query ? `?${query}` : ''}${hash !== null ? `#${hash}` : ''}`;
}

/**
 * Applies params parsed from an edited URL to the existing rows: enabled rows take the parsed values
 * in order (keeping their id/description), disabled rows stay where they are, extras are appended.
 */
export function mergeParams(existing: KeyValue[], parsed: { key: string; value: string }[], newId: () => string): KeyValue[] {
  const queue = [...parsed];
  const out: KeyValue[] = [];
  for (const row of existing) {
    if (!row.enabled) {
      out.push(row);
      continue;
    }
    const next = queue.shift();
    if (next) out.push({ ...row, ...next });
  }
  for (const p of queue) out.push({ id: newId(), ...p, description: '', enabled: true });
  return out;
}
