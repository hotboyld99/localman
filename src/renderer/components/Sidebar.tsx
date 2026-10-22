import { CollectionTree } from '../features/collections/CollectionTree';
import { EnvironmentsPanel } from '../features/environments/EnvironmentsPanel';
import { HistoryPanel } from '../features/history/HistoryPanel';
import { useWorkspace } from '../stores/workspace-store';
import type { SidebarSection } from './AppShell';

const SECTIONS: { id: SidebarSection; label: string }[] = [
  { id: 'collections', label: 'Collections' },
  { id: 'environments', label: 'Environments' },
  { id: 'history', label: 'History' },
];

interface Props {
  section: SidebarSection;
  onSectionChange(section: SidebarSection): void;
}

export function Sidebar({ section, onSectionChange }: Props) {
  const createCollection = useWorkspace((s) => s.createCollection);
  return (
    <div className="flex h-full flex-col">
      <nav className="flex border-b border-border" role="tablist">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={s.id === section}
            onClick={() => onSectionChange(s.id)}
            className={`flex-1 px-2 py-2 text-xs ${
              s.id === section ? 'border-b-2 border-accent text-text' : 'text-muted hover:text-text'
            }`}
          >
            {s.label}
          </button>
        ))}
      </nav>
      {section === 'collections' ? (
        <>
          <div className="flex items-center justify-end px-2 py-1">
            <button
              title="New Collection"
              aria-label="New Collection"
              onClick={() => void createCollection()}
              className="rounded px-2 text-base leading-6 text-muted hover:bg-elevated hover:text-text"
            >
              +
            </button>
          </div>
          <CollectionTree />
        </>
      ) : section === 'environments' ? (
        <EnvironmentsPanel />
      ) : (
        <HistoryPanel />
      )}
    </div>
  );
}
