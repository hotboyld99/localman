import { describe, expect, it } from 'vitest';
import { formatJson, minifyJson, validateJson } from '@shared/utils/json-body';

describe('json body', () => {
  it('formats and minifies plain JSON', () => {
    expect(formatJson('{"a":1,"b":[1,2]}')).toEqual({ ok: true, text: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}' });
    expect(minifyJson('{ "a" : 1 ,\n "b": "x y" }')).toEqual({ ok: true, text: '{"a":1,"b":"x y"}' });
  });

  it('keeps {{variables}} inside and outside strings', () => {
    const src = '{"id": {{user_id}}, "name": "Hi {{name}}!", "list": [{{a}}]}';
    expect(minifyJson(src)).toEqual({ ok: true, text: '{"id":{{user_id}},"name":"Hi {{name}}!","list":[{{a}}]}' });
    expect(formatJson('{"t":"{{$timestamp}}"}')).toEqual({ ok: true, text: '{\n  "t": "{{$timestamp}}"\n}' });
  });

  it('handles escaped quotes in strings', () => {
    expect(minifyJson('{"q": "say \\"{{x}}\\" now"}')).toEqual({ ok: true, text: '{"q":"say \\"{{x}}\\" now"}' });
  });

  it('reports invalid JSON without throwing', () => {
    const r = validateJson('{"a":1,}');
    expect(r.ok).toBe(false);
    expect(validateJson('{"a": {{x}}}')).toEqual({ ok: true, text: '{"a": {{x}}}' });
    expect(validateJson('   ')).toMatchObject({ ok: true });
  });
});
