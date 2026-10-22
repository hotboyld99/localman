import { useState } from 'react';
import { COMMON_HEADERS, HEADER_VALUES } from '@shared/constants/http-headers';
import type { HttpRequest, KeyValue } from '@shared/types/domain';
import { urlWithParams } from '@shared/utils/url-params';
import { KeyValueTable } from '../../components/KeyValueTable';
import { AuthEditor } from './AuthEditor';
import { BodyEditor } from './BodyEditor';
import { ScriptsEditor } from '../scripts/ScriptsEditor';
import { SettingsEditor } from './SettingsEditor';

type Section = 'params' | 'headers' | 'auth' | 'body' | 'scripts' | 'settings' | 'docs';

interface Props {
  request: HttpRequest;
  onChange(update: (r: HttpRequest) => HttpRequest): void;
}

const newKv = (patch: Partial<KeyValue>): KeyValue => ({
  id: crypto.randomUUID(),
  key: '',
  value: '',
  description: '',
  enabled: true,
  ...patch,
});

const enabledCount = (rows: KeyValue[]) => rows.filter((r) => r.enabled && r.key).length;

export function RequestEditor({ request, onChange }: Props) {
  const [section, setSection] = useState<Section>(request.body.type === 'none' ? 'params' : 'body');

  const sections: { id: Section; label: string; badge?: number | string }[] = [
    { id: 'params', label: 'Params', badge: enabledCount(request.params) || undefined },
    { id: 'headers', label: 'Headers', badge: enabledCount(request.headers) || undefined },
    { id: 'auth', label: 'Auth', badge: request.auth.type === 'inherit' || request.auth.type === 'none' ? undefined : '●' },
    { id: 'body', label: 'Body', badge: request.body.type === 'none' ? undefined : '●' },
    { id: 'scripts', label: 'Scripts', badge: request.scripts.preRequest?.trim() || request.scripts.tests?.trim() ? '●' : undefined },
    { id: 'settings', label: 'Settings' },
    { id: 'docs', label: 'Docs' },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label="Request sections" className="flex shrink-0 gap-4 border-b border-border px-3 text-xs">
        {sections.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={section === s.id}
            onClick={() => setSection(s.id)}
            className={`-mb-px border-b-2 py-2 ${section === s.id ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text'}`}
          >
            {s.label}
            {s.badge !== undefined && <span className="ml-1 text-[10px] text-accent">{s.badge}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {section === 'params' && (
          <KeyValueTable
            label="Query param"
            rows={request.params}
            newRow={newKv}
            onChange={(params) => onChange((r) => ({ ...r, params, url: urlWithParams(r.url, params) }))}
          />
        )}
        {section === 'headers' && (
          <KeyValueTable
            label="Header"
            rows={request.headers}
            newRow={newKv}
            keySuggestions={COMMON_HEADERS}
            valueSuggestions={(key) => HEADER_VALUES[key.toLowerCase()]}
            onChange={(headers) => onChange((r) => ({ ...r, headers }))}
          />
        )}
        {section === 'auth' && <AuthEditor auth={request.auth} onChange={(auth) => onChange((r) => ({ ...r, auth }))} />}
        {section === 'body' && <BodyEditor body={request.body} onChange={(body) => onChange((r) => ({ ...r, body }))} />}
        {section === 'scripts' && <ScriptsEditor scripts={request.scripts} onChange={(scripts) => onChange((r) => ({ ...r, scripts }))} />}
        {section === 'settings' && (
          <SettingsEditor settings={request.settings} onChange={(settings) => onChange((r) => ({ ...r, settings }))} />
        )}
        {section === 'docs' && (
          <textarea
            aria-label="Description"
            placeholder="Describe this request (Markdown)"
            value={request.description}
            onChange={(e) => {
              const description = e.target.value;
              onChange((r) => ({ ...r, description }));
            }}
            className="h-full w-full resize-none bg-transparent p-3 text-xs outline-none select-text"
          />
        )}
      </div>
    </div>
  );
}
