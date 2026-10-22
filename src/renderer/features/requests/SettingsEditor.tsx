import type { RequestSettings } from '@shared/types/domain';
import { Field, Select, TextInput } from './fields';

interface Props {
  settings: RequestSettings;
  onChange(settings: RequestSettings): void;
}

type Tri = 'default' | 'on' | 'off';
const toTri = (v: boolean | undefined): Tri => (v === undefined ? 'default' : v ? 'on' : 'off');
const fromTri = (v: Tri) => (v === 'default' ? undefined : v === 'on');

/** Per-request overrides; empty/default falls back to the global settings. */
export function SettingsEditor({ settings, onChange }: Props) {
  const tri = (label: string, key: 'followRedirects' | 'verifySsl') => (
    <Field label={label}>
      <Select
        aria-label={label}
        value={toTri(settings[key])}
        onChange={(e) => onChange({ ...settings, [key]: fromTri(e.target.value as Tri) })}
      >
        <option value="default">Use global setting</option>
        <option value="on">On</option>
        <option value="off">Off</option>
      </Select>
    </Field>
  );
  return (
    <div className="flex max-w-xl flex-col gap-3 p-3">
      <Field label="Timeout (ms)">
        <TextInput
          aria-label="Timeout (ms)"
          inputMode="numeric"
          placeholder="Global default (30000)"
          value={settings.timeoutMs ?? ''}
          onChange={(e) => {
            const n = Number.parseInt(e.target.value, 10);
            onChange({ ...settings, timeoutMs: Number.isFinite(n) && n > 0 ? n : undefined });
          }}
        />
      </Field>
      {tri('Follow redirects', 'followRedirects')}
      <Field label="Max redirects">
        <TextInput
          aria-label="Max redirects"
          inputMode="numeric"
          placeholder="10"
          value={settings.maxRedirects ?? ''}
          onChange={(e) => {
            const n = Number.parseInt(e.target.value, 10);
            onChange({ ...settings, maxRedirects: Number.isFinite(n) && n >= 0 ? n : undefined });
          }}
        />
      </Field>
      {tri('SSL verification', 'verifySsl')}
    </div>
  );
}
