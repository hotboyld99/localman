import { useMemo, useState } from 'react';
import type { Id } from '@shared/types/domain';
import { Button, Modal } from '../../components/Modal';
import { useTabs } from '../../stores/tabs-store';
import { useWorkspace } from '../../stores/workspace-store';
import { flattenVisible } from '../collections/tree';

interface Props {
  tabId: Id;
  onClose(saved: boolean): void;
}

/** "Save" for a never-saved request: pick a name and a collection/folder. */
export function SaveRequestDialog({ tabId, onClose }: Props) {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === tabId));
  const { children } = useWorkspace();
  const [name, setName] = useState(tab?.draft.name ?? 'New Request');
  const [newCollection, setNewCollection] = useState('My Collection');

  // Every collection and folder, fully expanded, as indented options.
  const locations = useMemo(() => {
    const all = new Set<Id>();
    for (const list of children.values()) for (const n of list) if (n.kind !== 'request') all.add(n.id);
    return flattenVisible(children, all).filter((r) => r.node.kind !== 'request');
  }, [children]);
  const [location, setLocation] = useState<Id>(locations[0]?.node.id ?? '');

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    let target = locations.find((l) => l.node.id === location)?.node;
    if (!target) {
      const id = await window.api.collections.create(newCollection.trim() || 'My Collection').catch(() => null);
      if (!id) return;
      target = { kind: 'collection', id, name: newCollection, sortOrder: 0 };
    }
    const collectionId = target.kind === 'collection' ? target.id : target.kind === 'folder' ? target.collectionId : '';
    const folderId = target.kind === 'folder' ? target.id : null;
    onClose(await useTabs.getState().saveAs(tabId, { collectionId, folderId, name: trimmed }));
  };

  return (
    <Modal
      title="Save Request"
      onClose={() => onClose(false)}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="flex flex-col gap-1 text-xs text-muted">
          Request name
          <input
            data-autofocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border border-border bg-bg px-2 py-1.5 text-sm text-text outline-none focus:border-accent"
          />
        </label>
        {locations.length ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Save to
            <select
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="rounded border border-border bg-bg px-2 py-1.5 text-sm text-text outline-none focus:border-accent"
            >
              {locations.map(({ node, depth }) => (
                <option key={node.id} value={node.id}>
                  {'  '.repeat(depth * 2)}
                  {node.kind === 'collection' ? '▣ ' : '▸ '}
                  {node.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-xs text-muted">
            New collection
            <input
              value={newCollection}
              onChange={(e) => setNewCollection(e.target.value)}
              className="rounded border border-border bg-bg px-2 py-1.5 text-sm text-text outline-none focus:border-accent"
            />
          </label>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
