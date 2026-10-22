import type { HttpMethod } from '@shared/types/domain';

const COLORS: Record<HttpMethod, string> = {
  GET: 'text-emerald-400',
  POST: 'text-amber-400',
  PUT: 'text-sky-400',
  PATCH: 'text-violet-400',
  DELETE: 'text-red-400',
  HEAD: 'text-muted',
  OPTIONS: 'text-muted',
};

export function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span className={`w-8 shrink-0 font-mono text-[10px] font-semibold ${COLORS[method]}`}>
      {method === 'DELETE' ? 'DEL' : method === 'OPTIONS' ? 'OPT' : method}
    </span>
  );
}
