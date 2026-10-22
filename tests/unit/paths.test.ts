import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { resolveWorkspacePaths } from '../../src/main/paths';

describe('resolveWorkspacePaths', () => {
  it('uses lowercase folder on Linux', () => {
    expect(resolveWorkspacePaths('linux', '/home/u/.config').root).toBe(join('/home/u/.config', 'localman'));
  });
  it('uses Localman on macOS/Windows and puts the db inside root', () => {
    const p = resolveWorkspacePaths('darwin', '/Users/u/Library/Application Support');
    expect(p.root).toBe(join('/Users/u/Library/Application Support', 'Localman'));
    expect(p.database).toBe(join(p.root, 'localman.db'));
  });
});
