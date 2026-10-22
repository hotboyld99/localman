import { describe, expect, it } from 'vitest';
import { createCipher, plainCipher } from '../../src/main/security/secrets';
import { redactHeaders, redactUrl } from '../../src/main/security/redact';

const fakeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from([...s].reverse().join(''), 'utf8'),
  decryptString: (b: Buffer) => [...b.toString('utf8')].reverse().join(''),
};

describe('secret cipher', () => {
  it('encrypts with a prefix and decrypts back', () => {
    const c = createCipher(fakeStorage);
    const stored = c.encrypt('abc123');
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain('abc123');
    expect(c.decrypt(stored)).toBe('abc123');
    expect(c.decrypt('legacy-plain')).toBe('legacy-plain');
  });

  it('falls back to plaintext when OS encryption is unavailable', () => {
    expect(plainCipher.available).toBe(false);
    expect(plainCipher.encrypt('x')).toBe('x');
    expect(plainCipher.decrypt('enc:v1:AAAA')).toBe('');
  });
});

describe('redaction', () => {
  it('masks sensitive headers and known secret values', () => {
    expect(
      redactHeaders(
        [
          ['Authorization', 'Bearer eyJabc123456789'],
          ['X-Custom', 'prefix-supersecretvalue'],
          ['Accept', '*/*'],
        ],
        ['supersecretvalue'],
      ),
    ).toEqual([
      ['Authorization', 'Bearer eyJa********6789'],
      ['X-Custom', 'prefix-supe********alue'],
      ['Accept', '*/*'],
    ]);
  });

  it('masks secret-looking query params', () => {
    expect(redactUrl('https://x.dev/a?page=1&api_key=sk_live_123456789#h')).toBe('https://x.dev/a?page=1&api_key=sk_l********6789#h');
  });
});
