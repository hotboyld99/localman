import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/ipc/contract';

export function StatusBar() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    window.api.app.getInfo().then(setInfo, () => setInfo(null));
  }, []);

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between border-t border-border bg-panel px-3 text-[11px] text-muted">
      <span>Local only · offline</span>
      {info && (
        <span title={info.dataDir}>
          v{info.version} · {info.dataDir}
        </span>
      )}
    </footer>
  );
}
