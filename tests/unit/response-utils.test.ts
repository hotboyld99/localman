import { describe, expect, it } from 'vitest';
import { jsonPathAt, valueAtPath } from '@shared/utils/json-path';
import { formatBytes, formatXml, parseSetCookies } from '@shared/utils/response-format';

const doc = JSON.stringify({ data: { users: [{ id: 1, name: 'A' }, { id: 2, 'first-name': 'B' }] }, ok: true }, null, 2);
const at = (needle: string, nth = 0) => {
  let i = -1;
  for (let k = 0; k <= nth; k++) i = doc.indexOf(needle, i + 1);
  return i + 1;
};

describe('jsonPathAt', () => {
  it('finds paths of keys and values', () => {
    expect(jsonPathAt(doc, at('"id"'))).toBe('data.users[0].id');
    expect(jsonPathAt(doc, at('"id"', 1))).toBe('data.users[1].id');
    expect(jsonPathAt(doc, at('"A"'))).toBe('data.users[0].name');
    expect(jsonPathAt(doc, at('"first-name"'))).toBe('data.users[1]["first-name"]');
    expect(jsonPathAt(doc, at('true'))).toBe('ok');
    expect(jsonPathAt(doc, 0)).toBe('');
  });

  it('reads values back by path', () => {
    const root = JSON.parse(doc);
    expect(valueAtPath(root, 'data.users[1]["first-name"]')).toBe('B');
    expect(valueAtPath(root, 'data.users[0]')).toEqual({ id: 1, name: 'A' });
    expect(valueAtPath(root, 'nope.x')).toBeUndefined();
  });
});

describe('response formatting', () => {
  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(12_700)).toBe('12 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('indents XML and keeps simple elements on one line', () => {
    expect(formatXml('<?xml version="1.0"?><a><b>text</b><c x="1"/><d><e>1</e></d></a>')).toBe(
      ['<?xml version="1.0"?>', '<a>', '  <b>text</b>', '  <c x="1"/>', '  <d>', '    <e>1</e>', '  </d>', '</a>'].join('\n'),
    );
  });

  it('parses Set-Cookie headers', () => {
    const [a, b] = parseSetCookies(['session_id=abc; Path=/api; HttpOnly; Secure; SameSite=Lax', 'csrf=x=y; Domain=.example.com'], 'api.example.com');
    expect(a).toMatchObject({ name: 'session_id', value: 'abc', path: '/api', httpOnly: true, secure: true, sameSite: 'Lax', domain: 'api.example.com', expires: 'Session' });
    expect(b).toMatchObject({ name: 'csrf', value: 'x=y', domain: 'example.com' });
  });
});
