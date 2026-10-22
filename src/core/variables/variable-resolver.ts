import type { HttpRequest, RequestAuth, RequestBody } from '@shared/types/domain';
import { DYNAMIC_VARIABLES } from './dynamic-variables';

/** Variables by scope; earlier scopes win: local > environment > collection > global. */
export interface VariableScopes {
  local?: Record<string, string>;
  environment?: Record<string, string>;
  collection?: Record<string, string>;
  global?: Record<string, string>;
}

export type VariableScope = keyof VariableScopes | 'dynamic';
const ORDER: (keyof VariableScopes)[] = ['local', 'environment', 'collection', 'global'];

export const VARIABLE_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;
export const DEFAULT_MAX_DEPTH = 10;

export interface Lookup {
  value: string;
  scope: VariableScope;
}

export function lookup(name: string, scopes: VariableScopes): Lookup | undefined {
  const dynamic = DYNAMIC_VARIABLES[name];
  if (dynamic) return { value: dynamic(), scope: 'dynamic' };
  for (const scope of ORDER) {
    const value = scopes[scope]?.[name];
    if (value !== undefined) return { value, scope };
  }
  return undefined;
}

export interface ResolveResult {
  value: string;
  /** Names that could not be resolved (missing, or cyclic beyond maxDepth). */
  unresolved: string[];
}

/**
 * Replaces `{{name}}` recursively (`base_url = https://{{api_host}}`). Unknown variables are left
 * as written. Recursion stops at `maxDepth`, which also breaks cycles like a → b → a.
 */
export function resolveString(input: string, scopes: VariableScopes, maxDepth = DEFAULT_MAX_DEPTH): ResolveResult {
  const unresolved = new Set<string>();
  const walk = (text: string, depth: number): string =>
    text.replace(VARIABLE_PATTERN, (match, name: string) => {
      const found = lookup(name, scopes);
      if (!found) {
        unresolved.add(name);
        return match;
      }
      if (!found.value.includes('{{')) return found.value;
      if (depth >= maxDepth) {
        unresolved.add(name);
        return match;
      }
      return walk(found.value, depth + 1);
    });
  return { value: input.includes('{{') ? walk(input, 1) : input, unresolved: [...unresolved] };
}

/** Resolves every user-editable string of a request. Descriptions and scripts are left alone. */
export function resolveRequest(req: HttpRequest, scopes: VariableScopes): { request: HttpRequest; unresolved: string[] } {
  const missing = new Set<string>();
  const r = (s: string) => {
    const res = resolveString(s, scopes);
    res.unresolved.forEach((n) => missing.add(n));
    return res.value;
  };
  const kv = <T extends { key: string; value: string }>(list: T[]) => list.map((x) => ({ ...x, key: r(x.key), value: r(x.value) }));

  const auth = ((a: RequestAuth): RequestAuth => {
    switch (a.type) {
      case 'bearer':
        return { ...a, token: r(a.token) };
      case 'basic':
        return { ...a, username: r(a.username), password: r(a.password) };
      case 'apikey':
        return { ...a, key: r(a.key), value: r(a.value) };
      default:
        return a;
    }
  })(req.auth);

  const body = ((b: RequestBody): RequestBody => {
    switch (b.type) {
      case 'raw':
        return { ...b, content: r(b.content) };
      case 'urlencoded':
        return { ...b, fields: kv(b.fields) };
      case 'form-data':
        return { ...b, fields: kv(b.fields) };
      case 'binary':
        return { ...b, filePath: r(b.filePath) };
      default:
        return b;
    }
  })(req.body);

  const request = { ...req, url: r(req.url), params: kv(req.params), headers: kv(req.headers), auth, body };
  return { request, unresolved: [...missing] };
}
