import type { HttpRequest, KeyValue } from '../types/domain';

const kv = (list: KeyValue[]) =>
  list.map((x) => [x.key, x.value, x.description ?? '', x.enabled] as const);

/**
 * Content of a request that "Save" persists. Ignores ids, tree placement and sort order,
 * so a draft compares equal to its saved copy even after a DB round trip.
 */
export function requestContent(r: HttpRequest): string {
  return JSON.stringify([
    r.name,
    r.method,
    r.url,
    kv(r.params),
    kv(r.headers),
    r.auth,
    r.body,
    r.scripts,
    r.settings,
    r.description,
  ]);
}

export function sameRequestContent(a: HttpRequest, b: HttpRequest): boolean {
  return requestContent(a) === requestContent(b);
}
