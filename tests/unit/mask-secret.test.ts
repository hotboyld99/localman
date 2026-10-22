import { describe, expect, it } from 'vitest';
import { maskSecret } from '@shared/utils/mask-secret';

describe('maskSecret', () => {
  it('keeps auth scheme and masks the middle of the token', () => {
    expect(maskSecret('Bearer eyJabc123456789')).toBe('Bearer eyJa********6789');
  });
  it('masks short secrets fully', () => {
    expect(maskSecret('abc123')).toBe('******');
  });
  it('masks raw tokens without a scheme', () => {
    expect(maskSecret('sk_live_1234567890')).toBe('sk_l********7890');
  });
});
