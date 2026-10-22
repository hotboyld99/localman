import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpResponse } from '@shared/types/domain';
import { newRequest } from '@shared/utils/new-request';
import { useHistory } from '@renderer/stores/history-store';
import { useResponses } from '@renderer/stores/response-store';
import { useTabs } from '@renderer/stores/tabs-store';
import { useToasts } from '@renderer/stores/toast-store';
import { useWorkspace } from '@renderer/stores/workspace-store';

const response = { status: 200 } as HttpResponse;

beforeEach(() => {
  useResponses.setState({ byTab: {} });
  useTabs.setState({ tabs: [{ id: 't', saved: null, draft: newRequest({ url: 'https://x' }) }], activeId: 't' });
  useToasts.setState({ toasts: [] });
  vi.spyOn(useHistory.getState(), 'load').mockResolvedValue();
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

describe('response store', () => {
  it('goes sending → done and ignores a second send while in flight', async () => {
    const d = deferred<HttpResponse>();
    const send = vi.fn().mockReturnValue(d.promise);
    vi.stubGlobal('window', { api: { http: { send } } });
    const first = useResponses.getState().send('t');
    await useResponses.getState().send('t');
    expect(send).toHaveBeenCalledTimes(1);
    expect(useResponses.getState().byTab['t']?.status).toBe('sending');
    d.resolve(response);
    await first;
    expect(useResponses.getState().byTab['t']).toEqual({ status: 'done', response });
  });

  it('keeps "cancelled" when the cancelled request settles later', async () => {
    const d = deferred<HttpResponse>();
    const cancel = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('window', { api: { http: { send: vi.fn().mockReturnValue(d.promise), cancel } } });
    const pending = useResponses.getState().send('t');
    useResponses.getState().cancel('t');
    expect(cancel).toHaveBeenCalledWith(expect.any(String));
    d.resolve(response); // a late answer must not overwrite the cancel
    await pending;
    expect(useResponses.getState().byTab['t']).toEqual({ status: 'cancelled' });
  });

  it('stores errors, and REQUEST_CANCELLED from main as cancelled', async () => {
    vi.stubGlobal('window', { api: { http: { send: vi.fn().mockRejectedValue({ code: 'DNS_ERROR', message: 'Could not resolve host x.' }) } } });
    await useResponses.getState().send('t');
    expect(useResponses.getState().byTab['t']).toEqual({ status: 'error', error: { code: 'DNS_ERROR', message: 'Could not resolve host x.' } });
    vi.stubGlobal('window', { api: { http: { send: vi.fn().mockRejectedValue({ code: 'REQUEST_CANCELLED', message: 'Request cancelled.' }) } } });
    await useResponses.getState().send('t');
    expect(useResponses.getState().byTab['t']).toEqual({ status: 'cancelled' });
  });
});

describe('workspace store', () => {
  it('delete shows an Undo toast that restores the node', async () => {
    const api = {
      nodes: { delete: vi.fn().mockResolvedValue(undefined), restore: vi.fn().mockResolvedValue(undefined) },
      workspace: { tree: vi.fn().mockResolvedValue([]) },
    };
    vi.stubGlobal('window', { api });
    useWorkspace.setState({ selectedId: 'r1' });
    await useWorkspace.getState().remove({ kind: 'request', id: 'r1' });
    expect(api.nodes.delete).toHaveBeenCalledWith({ kind: 'request', id: 'r1' });
    expect(useWorkspace.getState().selectedId).toBeNull();
    const toast = useToasts.getState().toasts[0];
    expect(toast).toMatchObject({ message: 'Request deleted.', action: { label: 'Undo' } });
    toast?.action?.run();
    await vi.waitFor(() => expect(api.nodes.restore).toHaveBeenCalledWith({ kind: 'request', id: 'r1' }));
  });

  it('reports failures as an error toast instead of throwing', async () => {
    vi.stubGlobal('window', { api: { collections: { create: vi.fn().mockRejectedValue({ code: 'VALIDATION_ERROR', message: 'Name is required' }) } } });
    await useWorkspace.getState().createCollection();
    expect(useToasts.getState().toasts[0]).toMatchObject({ kind: 'error', message: 'Name is required' });
  });
});
