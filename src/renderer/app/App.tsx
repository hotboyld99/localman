import { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { persistSession, restoreSession } from './session';
import { useShortcuts } from './useShortcuts';

export function App() {
  const [ready, setReady] = useState(false);
  useShortcuts();

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void restoreSession().then(() => {
      if (cancelled) return;
      cleanup = persistSession();
      setReady(true);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  return ready ? <AppShell /> : null;
}
