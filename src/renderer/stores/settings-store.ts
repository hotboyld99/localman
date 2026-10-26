import { create } from 'zustand';
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/constants/settings';
import { showError } from './toast-store';

interface SettingsState {
  settings: AppSettings;
  load(): Promise<void>;
  update(patch: Partial<AppSettings>): Promise<void>;
}

/** Theme and fonts are applied to <html>; everything else is read where it is used. */
export function applyAppearance(s: AppSettings): void {
  const root = document.documentElement;
  if (s.theme === 'system') delete root.dataset['theme'];
  else root.dataset['theme'] = s.theme;
  // UI sizes are rem-based and the base text is 13px at the default size.
  root.style.fontSize = `${(s.fontSize / 13) * 100}%`;
  // Empty = fall back to the stacks in index.css.
  for (const [prop, value] of [['--ui-font', s.fontFamily], ['--code-font', s.codeFontFamily]] as const) {
    if (value) root.style.setProperty(prop, value);
    else root.style.removeProperty(prop);
  }
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,

  async load() {
    try {
      const settings = await window.api.app.settings();
      applyAppearance(settings);
      set({ settings });
    } catch (err) {
      showError(err);
    }
  },

  async update(patch) {
    const optimistic = { ...get().settings, ...patch };
    applyAppearance(optimistic);
    set({ settings: optimistic });
    try {
      const saved = await window.api.app.updateSettings(patch);
      applyAppearance(saved);
      set({ settings: saved });
    } catch (err) {
      showError(err);
    }
  },
}));

/** Effective dark/light, following the OS when the theme is "system". */
export function isDarkTheme(theme: AppSettings['theme']): boolean {
  if (theme !== 'system') return theme === 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
