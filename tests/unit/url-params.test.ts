import { describe, expect, it } from 'vitest';
import type { KeyValue } from '@shared/types/domain';
import { mergeParams, parseQuery, urlWithParams } from '@shared/utils/url-params';

const kv = (key: string, value: string, enabled = true, id = key): KeyValue => ({ id, key, value, enabled, description: '' });
let n = 0;
const newId = () => `new${n++}`;

describe('url params', () => {
  it('parses raw query params without decoding', () => {
    expect(parseQuery('{{base}}/u?page=1&q=a%20b&flag&x={{id}}#top')).toEqual([
      { key: 'page', value: '1' },
      { key: 'q', value: 'a%20b' },
      { key: 'flag', value: '' },
      { key: 'x', value: '{{id}}' },
    ]);
    expect(parseQuery('https://a.dev/x')).toEqual([]);
    expect(parseQuery('https://a.dev/x?a=1=2')).toEqual([{ key: 'a', value: '1=2' }]);
  });

  it('rebuilds the query from enabled params and keeps the hash', () => {
    const url = urlWithParams('https://a.dev/u?old=1#frag', [kv('page', '1'), kv('off', 'x', false), kv('flag', '')]);
    expect(url).toBe('https://a.dev/u?page=1&flag#frag');
    expect(urlWithParams('https://a.dev/u?x=1', [])).toBe('https://a.dev/u');
  });

  it('merges URL edits into rows, keeping ids, descriptions and disabled rows', () => {
    const rows = [{ ...kv('page', '1'), description: 'Page' }, kv('debug', 'true', false), kv('limit', '20')];
    const merged = mergeParams(rows, parseQuery('/u?page=2&search=hi&extra=1'), newId);
    expect(merged.map((r) => [r.id, r.key, r.value, r.enabled])).toEqual([
      ['page', 'page', '2', true],
      ['debug', 'debug', 'true', false],
      ['limit', 'search', 'hi', true],
      ['new0', 'extra', '1', true],
    ]);
    expect(merged[0]?.description).toBe('Page');
    expect(mergeParams(rows, [], newId).map((r) => r.key)).toEqual(['debug']);
  });

  it('round-trips URL -> params -> URL', () => {
    const url = 'https://a.dev/u?a=1&b={{x}}&c';
    expect(urlWithParams(url, mergeParams([], parseQuery(url), newId))).toBe(url);
  });
});
