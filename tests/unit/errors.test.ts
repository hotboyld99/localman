import { describe, expect, it } from 'vitest';
import { toAppError } from '@shared/types/errors';

describe('toAppError', () => {
  it('passes AppError through', () => {
    const e = { code: 'INVALID_URL' as const, message: 'Invalid URL' };
    expect(toAppError(e)).toBe(e);
  });
  it('hides raw Error messages behind details', () => {
    const e = toAppError(new TypeError("Cannot read properties of undefined (reading 'x')"));
    expect(e.code).toBe('UNKNOWN_ERROR');
    expect(e.message).toBe('Something went wrong');
    expect(e.details).toContain('Cannot read properties');
  });
});
