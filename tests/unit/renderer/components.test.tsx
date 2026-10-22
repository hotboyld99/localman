// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyValue, TreeNode } from '@shared/types/domain';
import { KeyValueTable } from '@renderer/components/KeyValueTable';
import { createLookup, VariableContext } from '@renderer/features/environments/variable-context';
import { VariableInput } from '@renderer/features/environments/VariableInput';
import { ErrorView } from '@renderer/features/response/ErrorView';
import { SearchPalette, useSearch } from '@renderer/features/search/SearchPalette';
import { buildChildren } from '@renderer/features/collections/tree';
import { useTabs } from '@renderer/stores/tabs-store';
import { useWorkspace } from '@renderer/stores/workspace-store';
import { newRequest } from '@shared/utils/new-request';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const newKv = (patch: Partial<KeyValue>): KeyValue => ({ id: crypto.randomUUID(), key: '', value: '', enabled: true, ...patch });

function Table({ initial, onRows }: { initial: KeyValue[]; onRows?(rows: KeyValue[]): void }) {
  const [rows, setRows] = useState(initial);
  return (
    <KeyValueTable
      label="Header"
      rows={rows}
      newRow={newKv}
      keySuggestions={['Accept', 'Authorization']}
      onChange={(r) => {
        setRows(r);
        onRows?.(r);
      }}
    />
  );
}

describe('KeyValueTable', () => {
  it('adds a row from the empty row and keeps typing in it', async () => {
    const user = userEvent.setup();
    const onRows = vi.fn();
    render(<Table initial={[]} onRows={onRows} />);
    await user.type(screen.getByLabelText('New Header key'), 'Accept');
    expect(screen.getByLabelText('Header key')).toHaveProperty('value', 'Accept');
    expect(document.activeElement).toBe(screen.getByLabelText('Header key'));
    expect(onRows).toHaveBeenLastCalledWith([expect.objectContaining({ key: 'Accept', enabled: true })]);
    expect(document.querySelectorAll('datalist option')).toHaveLength(2);
  });

  it('toggles and removes rows', async () => {
    const user = userEvent.setup();
    const onRows = vi.fn();
    render(<Table initial={[newKv({ key: 'A', value: '1' }), newKv({ key: 'B', value: '2' })]} onRows={onRows} />);
    await user.click(screen.getByLabelText('Enable A'));
    expect(onRows).toHaveBeenLastCalledWith([expect.objectContaining({ key: 'A', enabled: false }), expect.objectContaining({ key: 'B' })]);
    await user.click(screen.getByLabelText('Remove B'));
    expect(onRows).toHaveBeenLastCalledWith([expect.objectContaining({ key: 'A' })]);
  });
});

describe('VariableInput', () => {
  const lookup = createLookup({ environment: { base_url: 'https://api.dev', token: 'tok_1234567890' } }, new Set(['environment:token']));

  it('colours defined and undefined variables and shows values on hover', () => {
    render(
      <VariableContext.Provider value={lookup}>
        <VariableInput aria-label="URL" value="{{base_url}}/users/{{user_id}}?t={{token}}" onChange={() => undefined} />
      </VariableContext.Provider>,
    );
    const defined = document.querySelector('[data-var="base_url"]') as HTMLElement;
    const missing = document.querySelector('[data-var="user_id"]') as HTMLElement;
    expect(defined.className).toMatch(/emerald/);
    expect(missing.className).toMatch(/orange/);

    // jsdom has no layout: give the token span a box so hover can find it.
    const secret = document.querySelector('[data-var="token"]') as HTMLElement;
    secret.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(screen.getByLabelText('URL'), { clientX: 10, clientY: 10 });
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('tok_********7890');
    expect(tip.textContent).not.toContain('tok_1234567890');
  });

  it('is a plain input without a variable context or variables', () => {
    const onChange = vi.fn();
    render(<VariableInput aria-label="Plain" value="https://x" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Plain'), { target: { value: 'https://y' } });
    expect(onChange).toHaveBeenCalledWith('https://y');
    expect(document.querySelector('[data-var]')).toBeNull();
  });
});

describe('ErrorView', () => {
  it('shows a friendly message with technical details on demand', async () => {
    const user = userEvent.setup();
    render(<ErrorView error={{ code: 'CONNECTION_REFUSED', message: 'Could not connect to api.example.com', details: 'ECONNREFUSED: connect ECONNREFUSED' }} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Request failed');
    expect(alert.textContent).not.toContain('ECONNREFUSED');
    await user.click(screen.getByRole('button', { name: /Technical details/ }));
    expect(alert.textContent).toContain('ECONNREFUSED');
  });
});

describe('SearchPalette', () => {
  it('finds a request with its breadcrumb and opens it with Enter', async () => {
    const user = userEvent.setup();
    const list: TreeNode[] = [
      { kind: 'collection', id: 'c1', name: 'User API', sortOrder: 0 },
      { kind: 'folder', id: 'f1', collectionId: 'c1', parentId: null, name: 'Authentication', sortOrder: 0 },
      { kind: 'request', id: 'r1', collectionId: 'c1', folderId: 'f1', name: 'Login', method: 'POST', url: '/login', sortOrder: 0 },
    ];
    useWorkspace.setState({ nodes: new Map(list.map((n) => [n.id, n])), children: buildChildren(list), expanded: new Set() });
    useTabs.setState({ tabs: [], activeId: null });
    const get = vi.fn().mockResolvedValue(newRequest({ id: 'r1', name: 'Login', collectionId: 'c1' }));
    vi.stubGlobal('api', { requests: { get } });

    Element.prototype.scrollIntoView = vi.fn(); // not implemented by jsdom
    render(<SearchPalette />);
    act(() => useSearch.getState().open('global'));
    await user.type(screen.getByRole('combobox'), 'log');
    const option = screen.getByRole('option');
    expect(within(option).getByText('Log').tagName).toBe('MARK');
    expect(option.textContent).toContain('User API › Authentication');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(get).toHaveBeenCalledWith('r1');
    expect(useWorkspace.getState().expanded.has('f1')).toBe(true);
  });
});
