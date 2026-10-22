import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeEditor';

// Monaco is large; load it on first use so startup stays fast.
const LazyEditor = lazy(() => import('./CodeEditor'));

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<div className="p-3 text-xs text-muted">Loading editor…</div>}>
      <LazyEditor {...props} />
    </Suspense>
  );
}
export type { CodeEditorProps };
