import { useState } from 'react';
import type { AppError } from '@shared/types/errors';

/** "Request failed / reason / technical details" — never a raw stack trace. */
export function ErrorView({ error }: { error: AppError }) {
  const [details, setDetails] = useState(false);
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <h3 className="text-sm font-semibold text-red-400">Request failed</h3>
      <p className="max-w-lg">{error.message}</p>
      {error.details && (
        <>
          <button className="text-xs text-muted hover:text-text" onClick={() => setDetails((v) => !v)}>
            Technical details [{details ? 'Hide' : 'Show'}]
          </button>
          {details && (
            <pre className="max-w-xl rounded border border-border bg-elevated p-2 text-left text-xs whitespace-pre-wrap select-text">
              {error.code}
              {'\n'}
              {error.details}
            </pre>
          )}
        </>
      )}
    </div>
  );
}
