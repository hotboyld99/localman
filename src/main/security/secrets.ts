/** Encrypts secret values at rest. Implemented with Electron safeStorage (OS keychain) in the app. */
export interface SecretCipher {
  readonly available: boolean;
  encrypt(plain: string): string;
  decrypt(stored: string): string;
}

const PREFIX = 'enc:v1:';

interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/**
 * Stored format: "enc:v1:<base64>" when encrypted. Without OS encryption (e.g. Linux without a
 * keyring) values are stored as-is and Settings shows a warning.
 */
export function createCipher(storage: SafeStorageLike | null): SecretCipher {
  const available = !!storage?.isEncryptionAvailable();
  return {
    available,
    encrypt: (plain) =>
      available && storage && plain ? PREFIX + storage.encryptString(plain).toString('base64') : plain,
    decrypt: (stored) => {
      if (!stored.startsWith(PREFIX)) return stored;
      if (!storage || !available) return '';
      try {
        return storage.decryptString(Buffer.from(stored.slice(PREFIX.length), 'base64'));
      } catch {
        return '';
      }
    },
  };
}

export const plainCipher: SecretCipher = createCipher(null);
