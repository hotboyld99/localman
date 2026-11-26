import type { ButtonHTMLAttributes } from 'react';
import { CodeDialog } from '../features/codegen/CodeDialog';
import { ContainerSettingsDialog } from '../features/collections/ContainerSettingsDialog';
import { EnvironmentSelector } from '../features/environments/EnvironmentSelector';
import { EnvironmentsDialog } from '../features/environments/EnvironmentsDialog';
import { ExportDialog, useExportDialog } from '../features/exporter/ExportDialog';
import { ImportDialog, useImportDialog } from '../features/importer/ImportDialog';
import { TabDialogs } from '../features/requests/tab-actions';
import { SearchPalette, useSearch } from '../features/search/SearchPalette';
import { SettingsDialog, useSettingsDialog } from '../features/settings/SettingsDialog';
import { RequestWorkspace } from '../features/requests/RequestWorkspace';
import { useResizable } from '../hooks/useResizable';
import { useTabs } from '../stores/tabs-store';
import { useToasts } from '../stores/toast-store';
import { useUi } from '../stores/ui-store';
import { useWorkspace } from '../stores/workspace-store';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { Toasts } from './Toasts';
import { isMac, shortcut } from '../app/platform';

export function AppShell() {
  const { sidebarWidth, sidebarSection, set } = useUi();
  const createCollection = useWorkspace((s) => s.createCollection);
  const newTab = useTabs((s) => s.newTab);
  const onResize = useResizable({ size: sidebarWidth, min: 200, max: 520, onChange: (w) => set({ sidebarWidth: w }) });

  return (
    <div className="flex h-full flex-col">
      <header className={`titlebar flex h-10 shrink-0 items-center gap-1 border-b border-border bg-panel px-3 ${isMac ? 'pl-20' : ''}`}>
        <span className="mr-3 font-semibold tracking-tight">Localman</span>
        <ToolbarButton onClick={() => newTab()} title={`New Request (${shortcut('N')})`}>
          New Request
        </ToolbarButton>
        <ToolbarButton
          onClick={() => {
            set({ sidebarSection: 'collections' });
            void createCollection();
          }}
        >
          New Collection
        </ToolbarButton>
        <ToolbarButton onClick={() => useImportDialog.getState().show()}>Import</ToolbarButton>
        <ToolbarButton onClick={exportSelected}>Export</ToolbarButton>
        <span className="flex-1" />
        <button
          onClick={() => useSearch.getState().open('global')}
          className="mr-2 flex w-64 items-center justify-between rounded border border-border bg-bg px-2 py-1 text-xs text-muted hover:text-text"
        >
          Search…<kbd className="font-sans text-[10px]">{shortcut('K')}</kbd>
        </button>
        <EnvironmentSelector />
        <ToolbarButton title={`Settings (${shortcut(',')})`} onClick={() => useSettingsDialog.getState().open()}>
          Settings
        </ToolbarButton>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside style={{ width: sidebarWidth }} className="shrink-0 border-r border-border bg-panel">
          <Sidebar section={sidebarSection} onSectionChange={(s) => set({ sidebarSection: s })} />
        </aside>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onPointerDown={onResize}
          className="w-1 shrink-0 cursor-col-resize hover:bg-accent/40"
        />
        <main className="min-w-0 flex-1">
          <RequestWorkspace />
        </main>
      </div>
      <StatusBar />
      <Toasts />
      <TabDialogs />
      <EnvironmentsDialog />
      <ContainerSettingsDialog />
      <ImportDialog />
      <ExportDialog />
      <CodeDialog />
      <SearchPalette />
      <SettingsDialog />
    </div>
  );
}

/** Exports the collection that contains the node selected in the sidebar. */
function exportSelected() {
  const { nodes, selectedId } = useWorkspace.getState();
  const node = selectedId ? nodes.get(selectedId) : undefined;
  const collection = node && nodes.get(node.kind === 'collection' ? node.id : node.collectionId);
  if (!collection) {
    useToasts.getState().show({ kind: 'info', message: 'Select a collection in the sidebar to export it.' });
    return;
  }
  useExportDialog.getState().open({ kind: 'collection', id: collection.id, name: collection.name });
}

function ToolbarButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className="rounded px-2 py-1 text-xs text-muted hover:bg-elevated hover:text-text" />;
}

export type SidebarSection = 'collections' | 'environments' | 'history';
