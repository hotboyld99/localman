import type { HttpRequest } from '../types/domain';

/** A blank, unsaved request. `crypto.randomUUID` exists in both Node and the renderer. */
export function newRequest(input: Partial<HttpRequest> = {}): HttpRequest {
  return {
    id: crypto.randomUUID(),
    collectionId: null,
    folderId: null,
    name: 'New Request',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    auth: { type: 'inherit' },
    body: { type: 'none' },
    scripts: {},
    settings: {},
    description: '',
    sortOrder: 0,
    ...input,
  };
}
