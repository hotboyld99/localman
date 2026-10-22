import type { TreeNode } from '@shared/types/domain';
import type { MenuItem } from '../../components/ContextMenu';
import { useCodeDialog } from '../codegen/CodeDialog';
import { copyAsCurlItems } from '../codegen/copy-as-curl';
import { showError } from '../../stores/toast-store';
import { useExportDialog } from '../exporter/ExportDialog';
import { useContainerDialog } from './ContainerSettingsDialog';
import { useTabs } from '../../stores/tabs-store';
import { useWorkspace } from '../../stores/workspace-store';

/** Context menu entries for a tree node. */
export function nodeMenu(node: TreeNode): MenuItem[] {
  const ws = useWorkspace.getState();
  const ref = { kind: node.kind, id: node.id };
  const common: MenuItem[] = [
    { label: 'Rename', hint: 'F2', onSelect: () => ws.startRename(node.id) },
    { label: 'Duplicate', onSelect: () => void ws.duplicate(ref) },
    'separator',
    { label: 'Delete', hint: '⌫', danger: true, onSelect: () => void ws.remove(ref) },
  ];
  if (node.kind === 'request') {
    return [
      { label: 'Open', onSelect: () => void useTabs.getState().openRequest(node.id) },
      'separator',
      ...copyAsCurlItems(() => window.api.requests.get(node.id)),
      { label: 'Generate Code', onSelect: () => void window.api.requests.get(node.id).then(useCodeDialog.getState().open, showError) },
      'separator',
      ...common,
    ];
  }
  return [
    { label: 'New Request', onSelect: () => void ws.createRequest(node) },
    { label: 'New Folder', onSelect: () => void ws.createFolder(node) },
    'separator',
    {
      label: node.kind === 'collection' ? 'Variables, Auth & Scripts…' : 'Auth & Scripts…',
      onSelect: () => useContainerDialog.getState().open(ref),
    },
    ...(node.kind === 'collection'
      ? [{ label: 'Export…', onSelect: () => useExportDialog.getState().open({ kind: 'collection', id: node.id, name: node.name }) }]
      : []),
    ...common,
  ];
}
