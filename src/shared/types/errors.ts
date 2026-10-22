export const ERROR_CODES = [
  'DNS_ERROR',
  'CONNECTION_REFUSED',
  'CONNECTION_TIMEOUT',
  'REQUEST_TIMEOUT',
  'TLS_ERROR',
  'PROXY_ERROR',
  'INVALID_URL',
  'SCRIPT_ERROR',
  'VARIABLE_ERROR',
  'REQUEST_CANCELLED',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'UNKNOWN_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Serializable, user-facing error. `details` holds technical info shown behind "Show details". */
export interface AppError {
  code: ErrorCode;
  message: string;
  details?: string;
}

export function isAppError(value: unknown): value is AppError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as AppError).message === 'string' &&
    ERROR_CODES.includes((value as AppError).code)
  );
}

/** Normalizes anything thrown into an AppError without leaking raw stack traces to the UI. */
export function toAppError(value: unknown): AppError {
  if (isAppError(value)) return value;
  if (value instanceof Error) {
    return { code: 'UNKNOWN_ERROR', message: 'Something went wrong', details: value.message };
  }
  return { code: 'UNKNOWN_ERROR', message: 'Something went wrong', details: String(value) };
}
