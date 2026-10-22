import { describe, expect, it } from 'vitest';
import { lookup, resolveRequest, resolveString, type VariableScopes } from '@core/variables/variable-resolver';
import { newRequest } from '@shared/utils/new-request';

const scopes: VariableScopes = {
  local: { token: 'local-token' },
  environment: { base_url: 'https://{{api_host}}', user_id: '123', token: 'env-token', api_host: 'api.example.com' },
  collection: { version: 'v2', user_id: 'collection-user' },
  global: { api_version: 'v1', version: 'v0' },
};

describe('VariableResolver', () => {
  it('resolves by priority local > environment > collection > global', () => {
    expect(resolveString('{{token}} {{user_id}} {{version}} {{api_version}}', scopes).value).toBe('local-token 123 v2 v1');
    expect(lookup('version', scopes)).toEqual({ value: 'v2', scope: 'collection' });
  });

  it('resolves nested variables', () => {
    expect(resolveString('{{base_url}}/{{api_version}}/users/{{user_id}}', scopes)).toEqual({
      value: 'https://api.example.com/v1/users/123',
      unresolved: [],
    });
  });

  it('keeps unknown variables and reports them', () => {
    expect(resolveString('{{base_url}}/{{missing}}', scopes)).toEqual({ value: 'https://api.example.com/{{missing}}', unresolved: ['missing'] });
  });

  it('stops cycles at the recursion limit', () => {
    const res = resolveString('{{a}}', { environment: { a: '{{b}}', b: '{{a}}' } });
    expect(res.value).toMatch(/^\{\{[ab]\}\}$/);
    expect(res.unresolved.length).toBeGreaterThan(0);
  });

  it('tolerates spaces inside braces', () => {
    expect(resolveString('{{ user_id }}', scopes).value).toBe('123');
  });

  it('generates dynamic variables per occurrence', () => {
    const { value } = resolveString('{{$randomUUID}}|{{$randomUUID}}|{{$timestamp}}|{{$randomEmail}}|{{$randomInt}}', {});
    const [a, b, ts, email, int] = value.split('|');
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
    expect(Number(ts)).toBeGreaterThan(1_600_000_000);
    expect(email).toMatch(/^[a-z.]+\d*@example\.com$/);
    expect(Number(int)).toBeLessThanOrEqual(1000);
  });

  it('resolves URL, params, headers, auth and body of a request', () => {
    const { request, unresolved } = resolveRequest(
      newRequest({
        url: '{{base_url}}/users/{{user_id}}',
        params: [{ id: '1', key: 'v', value: '{{version}}', enabled: true }],
        headers: [{ id: '2', key: 'X-{{api_version}}', value: '{{nope}}', enabled: true }],
        auth: { type: 'bearer', token: '{{token}}' },
        body: { type: 'raw', language: 'json', content: '{"id": {{user_id}}}' },
      }),
      scopes,
    );
    expect(request.url).toBe('https://api.example.com/users/123');
    expect(request.params[0]?.value).toBe('v2');
    expect(request.headers[0]).toMatchObject({ key: 'X-v1', value: '{{nope}}' });
    expect(request.auth).toEqual({ type: 'bearer', token: 'local-token' });
    expect(request.body).toMatchObject({ content: '{"id": 123}' });
    expect(unresolved).toEqual(['nope']);
  });
});
