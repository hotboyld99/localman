import { useImportDialog } from '../features/importer/ImportDialog';
import { useTabs } from '../stores/tabs-store';
import { Button } from './Modal';

export function Welcome() {
  const newTab = useTabs((s) => s.newTab);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-xl font-semibold">Welcome to Localman</h1>
      <p className="text-muted">Create your first request</p>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => newTab()}>
          New Request
        </Button>
        <Button onClick={() => useImportDialog.getState().show()}>Import Postman Collection</Button>
      </div>
      <div>
        <button
          className="text-xs text-accent hover:underline"
          onClick={() => newTab({ name: 'Sample Request', url: 'https://httpbin.org/get' })}
        >
          Open sample request (GET https://httpbin.org/get)
        </button>
      </div>
      <p className="mt-4 text-xs text-muted">
        All workspace data is stored locally on this computer. No account. No cloud sync. No telemetry.
      </p>
    </div>
  );
}
