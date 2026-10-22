import { useEffect, useState, type ReactNode } from 'react';
import type { HttpResponse, Id } from '@shared/types/domain';
import { parseSetCookies } from '@shared/utils/response-format';
import { useResponses } from '../../stores/response-store';
import { ErrorView } from './ErrorView';
import { ResponseBody } from './ResponseBody';
import { ResponseMeta } from './ResponseMeta';
import { shortcut } from '../../app/platform';

type Tab = 'body' | 'headers' | 'cookies' | 'tests' | 'console';

export function ResponsePane({ tabId }: { tabId: Id }) {
  const state = useResponses((s) => s.byTab[tabId]);
  const cancel = useResponses((s) => s.cancel);

  if (!state) {
    return <Centered>Enter a URL and click Send ({shortcut('↵')}) to get a response.</Centered>;
  }
  if (state.status === 'sending') {
    return (
      <Centered>
        <Elapsed since={state.startedAt} />
        <button className="mt-2 rounded border border-border px-3 py-1 text-xs hover:bg-elevated" onClick={() => cancel(tabId)}>
          Cancel
        </button>
      </Centered>
    );
  }
  if (state.status === 'cancelled') return <Centered>Request cancelled.</Centered>;
  if (state.status === 'error') return <ErrorView error={state.error} />;
  return <ResponseView response={state.response} />;
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-muted">{children}</div>;
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  return <p role="status">Sending… {((now - since) / 1000).toFixed(1)} s</p>;
}

function ResponseView({ response }: { response: HttpResponse }) {
  const [tab, setTab] = useState<Tab>('body');
  const setCookies = response.headers.filter((h) => h.key.toLowerCase() === 'set-cookie').map((h) => h.value);
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'body', label: 'Body' },
    { id: 'headers', label: 'Headers', count: response.headers.length },
    { id: 'cookies', label: 'Cookies', count: setCookies.length || undefined },
    ...(response.tests.length
      ? [{ id: 'tests' as const, label: `Tests ${response.tests.filter((t) => t.passed).length}/${response.tests.length}` }]
      : []),
    { id: 'console', label: 'Console' },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-4 border-b border-border px-3">
        <div role="tablist" aria-label="Response sections" className="flex gap-4 text-xs">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px border-b-2 py-2 ${tab === t.id ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text'}`}
            >
              {t.label}
              {t.count !== undefined && <span className="ml-1 text-[10px] text-muted">({t.count})</span>}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <ResponseMeta response={response} />
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === 'body' && <ResponseBody response={response} />}
        {tab === 'headers' && <PairsTable label="Response headers" rows={response.headers.map((h) => [h.key, h.value])} />}
        {tab === 'cookies' && <CookiesTable response={response} values={setCookies} />}
        {tab === 'tests' && <TestsView response={response} />}
        {tab === 'console' && <ConsoleView response={response} />}
      </div>
    </div>
  );
}

function PairsTable({ label, rows }: { label: string; rows: string[][] }) {
  return (
    <table aria-label={label} className="w-full text-xs">
      <tbody>
        {rows.map((cells, i) => (
          <tr key={i} className="border-b border-border align-top">
            {cells.map((c, j) => (
              <td key={j} className={`px-3 py-1 font-mono break-all select-text ${j === 0 ? 'w-1/3 text-muted' : ''}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CookiesTable({ response, values }: { response: HttpResponse; values: string[] }) {
  if (!values.length) return <Centered>No cookies were set by this response.</Centered>;
  const cookies = parseSetCookies(values, new URL(response.url).hostname);
  return (
    <table aria-label="Cookies" className="w-full text-xs">
      <thead>
        <tr className="border-b border-border text-left text-muted">
          {['Name', 'Value', 'Domain', 'Path', 'Expires', 'HttpOnly', 'Secure'].map((h) => (
            <th key={h} className="px-3 py-1 font-normal">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cookies.map((c, i) => (
          <tr key={i} className="border-b border-border font-mono select-text">
            <td className="px-3 py-1">{c.name}</td>
            <td className="px-3 py-1 break-all">{c.value}</td>
            <td className="px-3 py-1">{c.domain}</td>
            <td className="px-3 py-1">{c.path}</td>
            <td className="px-3 py-1">{c.expires}</td>
            <td className="px-3 py-1">{c.httpOnly ? '✓' : ''}</td>
            <td className="px-3 py-1">{c.secure ? '✓' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TestsView({ response }: { response: HttpResponse }) {
  const passed = response.tests.filter((t) => t.passed).length;
  const failed = response.tests.length - passed;
  return (
    <div className="p-3 text-xs">
      <ul aria-label="Test results" className="flex flex-col gap-1">
        {response.tests.map((t, i) => (
          <li key={i} className="flex gap-2">
            <span className={t.passed ? 'text-emerald-400' : 'text-red-400'}>{t.passed ? '✓' : '✗'}</span>
            <span>
              {t.name}
              {t.error && <span className="block text-red-400 select-text">{t.error}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-border pt-2" aria-label="Test summary">
        <span className="text-emerald-400">{passed} passed</span>
        {failed > 0 && <span className="ml-3 text-red-400">{failed} failed</span>}
      </p>
    </div>
  );
}

const LEVEL_CLASS = { log: 'text-muted', info: 'text-text', warn: 'text-amber-400', error: 'text-red-400' };

function ConsoleView({ response }: { response: HttpResponse }) {
  return (
    <div aria-label="Console" className="p-3 font-mono text-xs select-text">
      {response.console.map((e, i) => (
        <div key={i} className={`whitespace-pre-wrap ${LEVEL_CLASS[e.level]}`}>
          {e.message}
        </div>
      ))}
    </div>
  );
}
