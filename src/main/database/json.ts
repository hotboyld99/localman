/** Parses a JSON column, falling back when the stored value is missing or corrupt. */
export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Splits rows into chunks so multi-row inserts stay under SQLite's bound-parameter limit. */
export function chunk<T>(items: T[], size = 300): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
