export const THEMES = ['dark', 'light', 'system'] as const;
export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export const HISTORY_LIMITS = [100, 500, 1000, null] as const;

/** Application settings (Settings dialog). Stored as one JSON value in app_settings['app.settings']. */
export interface AppSettings {
  theme: (typeof THEMES)[number];
  /** Base UI/editor font size in px. */
  fontSize: number;
  /** CSS font-family for the interface; '' = system default. */
  fontFamily: string;
  /** CSS font-family for editors and monospace fields; '' = default. */
  codeFontFamily: string;
  autoSave: boolean;
  requestTimeoutMs: number;
  followRedirects: boolean;
  maxRedirects: number;
  verifySsl: boolean;
  /** Max history entries; null = unlimited. */
  historyLimit: number | null;
  logLevel: (typeof LOG_LEVELS)[number];
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  fontSize: 13,
  fontFamily: '',
  codeFontFamily: '',
  autoSave: true,
  requestTimeoutMs: 30_000,
  followRedirects: true,
  maxRedirects: 10,
  verifySsl: true,
  historyLimit: 500,
  logLevel: 'warn',
};

const int = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
/** A font-family list such as `Inter, sans-serif`; rejects anything that could end the CSS declaration. */
const font = (v: unknown) => (typeof v === 'string' && v.length <= 200 && !/[;{}<>\\]/.test(v) ? v.trim() : undefined);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const oneOf = <T>(list: readonly T[], v: unknown): T | undefined => (list.includes(v as T) ? (v as T) : undefined);

/** Keeps only valid fields of an untrusted patch (from the renderer or a backup file). */
export function sanitizeSettings(patch: unknown): Partial<AppSettings> {
  const p = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<string, unknown>;
  const out: Partial<AppSettings> = {
    theme: oneOf(THEMES, p['theme']),
    fontSize: int(p['fontSize'], 10, 20),
    fontFamily: font(p['fontFamily']),
    codeFontFamily: font(p['codeFontFamily']),
    autoSave: bool(p['autoSave']),
    requestTimeoutMs: int(p['requestTimeoutMs'], 1000, 600_000),
    followRedirects: bool(p['followRedirects']),
    maxRedirects: int(p['maxRedirects'], 0, 50),
    verifySsl: bool(p['verifySsl']),
    historyLimit: 'historyLimit' in p ? oneOf(HISTORY_LIMITS, p['historyLimit']) : undefined,
    logLevel: oneOf(LOG_LEVELS, p['logLevel']),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Partial<AppSettings>;
}
