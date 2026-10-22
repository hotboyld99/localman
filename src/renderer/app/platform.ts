export const isMac = navigator.platform.toLowerCase().includes('mac');

/** Shortcut label for the platform: shortcut('K') → "⌘K" on macOS, "Ctrl+K" elsewhere. */
export function shortcut(key: string, opts: { shift?: boolean } = {}): string {
  if (isMac) return `${opts.shift ? '⇧' : ''}⌘${key}`;
  return `Ctrl+${opts.shift ? 'Shift+' : ''}${key}`;
}
