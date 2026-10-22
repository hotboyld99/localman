import type { RequestAuth } from '@shared/types/domain';

/** Effective auth: the request's own, or the nearest non-inherit parent (folders nearest-first, then collection). */
export function resolveInheritedAuth(own: RequestAuth, parents: RequestAuth[]): RequestAuth {
  if (own.type !== 'inherit') return own;
  return parents.find((a) => a.type !== 'inherit') ?? { type: 'none' };
}

const hasHeader = (headers: [string, string][], name: string) =>
  headers.some(([k]) => k.toLowerCase() === name.toLowerCase());

/**
 * Adds auth to headers or URL. An Authorization header the user typed explicitly wins over the Auth tab.
 * Returns the (possibly updated) URL.
 */
export function applyAuth(auth: RequestAuth, url: string, headers: [string, string][]): string {
  switch (auth.type) {
    case 'bearer':
      if (auth.token && !hasHeader(headers, 'authorization')) headers.push(['Authorization', `Bearer ${auth.token}`]);
      return url;
    case 'basic':
      if (!hasHeader(headers, 'authorization')) {
        const encoded = Buffer.from(`${auth.username}:${auth.password}`, 'utf8').toString('base64');
        headers.push(['Authorization', `Basic ${encoded}`]);
      }
      return url;
    case 'apikey': {
      if (!auth.key) return url;
      if (auth.addTo === 'header') {
        if (!hasHeader(headers, auth.key)) headers.push([auth.key, auth.value]);
        return url;
      }
      const [beforeHash, hash] = splitHash(url);
      const sep = beforeHash.includes('?') ? (beforeHash.endsWith('?') || beforeHash.endsWith('&') ? '' : '&') : '?';
      return `${beforeHash}${sep}${encodeURIComponent(auth.key)}=${encodeURIComponent(auth.value)}${hash}`;
    }
    default:
      return url;
  }
}

function splitHash(url: string): [string, string] {
  const i = url.indexOf('#');
  return i < 0 ? [url, ''] : [url.slice(0, i), url.slice(i)];
}
