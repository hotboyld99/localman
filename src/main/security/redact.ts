import { maskSecret } from '@shared/utils/mask-secret';

const SENSITIVE_HEADERS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token)$/i;
const SENSITIVE_PARAM = /(token|key|secret|password|passwd|pwd|signature|sig|auth|session)/i;

/** Replaces every occurrence of a known secret value (e.g. secret env vars) with its masked form. */
export function redactValues(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s.length >= 4) out = out.split(s).join(maskSecret(s));
  return out;
}

export function redactHeaders(headers: [string, string][], secrets: string[] = []): [string, string][] {
  return headers.map(([k, v]) => [k, SENSITIVE_HEADERS.test(k) ? maskSecret(v) : redactValues(v, secrets)]);
}

/** Masks query values whose names look secret, plus any known secret values. */
export function redactUrl(url: string, secrets: string[] = []): string {
  const q = url.indexOf('?');
  if (q < 0) return redactValues(url, secrets);
  const hashAt = url.indexOf('#', q);
  const query = url.slice(q + 1, hashAt < 0 ? undefined : hashAt);
  const masked = query
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      if (eq < 0) return part;
      const key = part.slice(0, eq);
      return SENSITIVE_PARAM.test(key) ? `${key}=${maskSecret(part.slice(eq + 1))}` : part;
    })
    .join('&');
  return redactValues(url.slice(0, q + 1) + masked + (hashAt < 0 ? '' : url.slice(hashAt)), secrets);
}
