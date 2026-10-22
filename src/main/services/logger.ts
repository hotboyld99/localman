import { appendFileSync, renameSync, statSync } from 'node:fs';

const LEVELS = ['error', 'warn', 'info', 'debug'] as const;
export type LogLevel = (typeof LEVELS)[number];

const MAX_BYTES = 5 * 1024 * 1024;

// Production default is "warn"; dev shows everything. Settings can change it at runtime.
let threshold: LogLevel = process.env['NODE_ENV'] === 'development' ? 'debug' : 'warn';
let file: string | null = null;

export function setLogLevel(level: LogLevel): void {
  threshold = level;
}

/** Also append to `<workspace>/logs/localman.log`, rotating to `.1` past 5 MB. */
export function setLogFile(path: string): void {
  file = path;
}

function writeFile(line: string): void {
  if (!file) return;
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${line}\n`);
  } catch {
    // Logging must never break the app.
  }
}

function log(level: LogLevel, message: string): void {
  if (LEVELS.indexOf(level) > LEVELS.indexOf(threshold)) return;
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
  writeFile(line);
}

/** Never pass raw secrets (Authorization, Cookie, API keys, passwords); mask with maskSecret() first. */
export const logger = {
  error: (m: string) => log('error', m),
  warn: (m: string) => log('warn', m),
  info: (m: string) => log('info', m),
  debug: (m: string) => log('debug', m),
};
