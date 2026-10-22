import { useState } from 'react';
import { useToasts, type Toast } from '../stores/toast-store';

export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-8 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToasts((s) => s.dismiss);
  const [showDetails, setShowDetails] = useState(false);
  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto max-w-md rounded-md border bg-elevated px-3 py-2 shadow-lg ${
        toast.kind === 'error' ? 'border-red-500/50' : 'border-border'
      }`}
    >
      <div className="flex items-center gap-3">
        <span>{toast.message}</span>
        {toast.action && (
          <button
            className="font-medium text-accent hover:underline"
            onClick={() => {
              toast.action?.run();
              dismiss(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        )}
        {toast.details && (
          <button className="text-xs text-muted hover:text-text" onClick={() => setShowDetails((v) => !v)}>
            {showDetails ? 'Hide' : 'Show'} details
          </button>
        )}
        <button aria-label="Dismiss" className="text-muted hover:text-text" onClick={() => dismiss(toast.id)}>
          ×
        </button>
      </div>
      {showDetails && <pre className="mt-2 text-xs whitespace-pre-wrap text-muted select-text">{toast.details}</pre>}
    </div>
  );
}
