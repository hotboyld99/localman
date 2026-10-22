import { useState } from 'react';
import type { HttpResponse, ResponseTimings } from '@shared/types/domain';
import { formatBytes } from '@shared/utils/response-format';

export function statusColor(status: number): string {
  if (status >= 500) return 'text-red-400';
  if (status >= 400) return 'text-amber-400';
  if (status >= 300) return 'text-sky-400';
  return 'text-emerald-400';
}

const PHASES: [keyof ResponseTimings, string][] = [
  ['dns', 'DNS Lookup'],
  ['tcp', 'TCP Handshake'],
  ['tls', 'TLS Handshake'],
  ['ttfb', 'Waiting (TTFB)'],
  ['download', 'Download'],
];

/** Status · time (hover for the phase breakdown) · size. */
export function ResponseMeta({ response }: { response: HttpResponse }) {
  const [open, setOpen] = useState(false);
  const t = response.timings;
  return (
    <div className="flex items-center gap-4 text-xs">
      <span>
        Status: <strong className={statusColor(response.status)}>{`${response.status} ${response.statusText}`.trim()}</strong>
      </span>
      <span className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
        Time: <strong className="text-emerald-400">{t.total} ms</strong>
        {open && (
          <span role="tooltip" className="absolute top-5 right-0 z-30 w-56 rounded border border-border bg-elevated p-2 shadow-lg">
            {PHASES.map(([key, label]) => (
              <span key={key} className="flex justify-between py-0.5">
                <span className="text-muted">{label}</span>
                <span>{t[key] === undefined ? '—' : `${t[key]} ms`}</span>
              </span>
            ))}
            <span className="mt-1 flex justify-between border-t border-border pt-1 font-semibold">
              <span>Total</span>
              <span>{t.total} ms</span>
            </span>
          </span>
        )}
      </span>
      <span>
        Size: <strong className="text-emerald-400">{formatBytes(response.sizeBytes)}</strong>
      </span>
    </div>
  );
}
