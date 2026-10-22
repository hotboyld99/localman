/**
 * Masks a secret for display/logging, keeping a short prefix and suffix.
 * "Bearer eyJabc123456789" -> "Bearer eyJa********6789"
 * A known auth scheme prefix ("Bearer ", "Basic ") is preserved as-is.
 */
export function maskSecret(value: string, visible = 4): string {
  const scheme = /^(Bearer|Basic|Digest|Token)\s+/i.exec(value)?.[0] ?? '';
  const secret = value.slice(scheme.length);
  if (secret.length <= visible * 2) return scheme + '*'.repeat(secret.length);
  return `${scheme}${secret.slice(0, visible)}********${secret.slice(-visible)}`;
}
