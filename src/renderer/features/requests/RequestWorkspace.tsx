import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useEnvironments } from '../../stores/environment-store';
import { useResponses } from '../../stores/response-store';
import { useTabs } from '../../stores/tabs-store';
import { useUi } from '../../stores/ui-store';
import { Welcome } from '../../components/Welcome';
import { createLookup, VariableContext } from '../environments/variable-context';
import { ResponsePane } from '../response/ResponsePane';
import { RequestEditor } from './RequestEditor';
import { TabBar } from './TabBar';
import { UrlBar } from './UrlBar';

/** Tab bar, then the active tab's editor and response in a resizable vertical split. */
export function RequestWorkspace() {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === s.activeId));
  const updateDraft = useTabs((s) => s.updateDraft);
  const sending = useResponses((s) => (tab ? s.byTab[tab.id]?.status === 'sending' : false));
  const { send, cancel } = useResponses.getState();
  const ratio = useUi((s) => s.requestPaneRatio);
  const splitRef = useRef<HTMLDivElement>(null);

  const { environments, globals, collectionVars, loadCollection } = useEnvironments();
  const collectionId = tab?.draft.collectionId ?? null;
  useEffect(() => {
    if (collectionId && !collectionVars[collectionId]) void loadCollection(collectionId);
  }, [collectionId, collectionVars, loadCollection]);

  const lookup = useMemo(() => {
    const active = environments.find((e) => e.isActive);
    const coll = collectionId ? (collectionVars[collectionId] ?? []) : [];
    const rec = (vars: typeof globals) => Object.fromEntries(vars.filter((v) => v.enabled).map((v) => [v.key, v.value]));
    const secrets = new Set([
      ...(active?.variables ?? []).filter((v) => v.isSecret).map((v) => `environment:${v.key}`),
      ...coll.filter((v) => v.isSecret).map((v) => `collection:${v.key}`),
      ...globals.filter((v) => v.isSecret).map((v) => `global:${v.key}`),
    ]);
    return createLookup({ environment: rec(active?.variables ?? []), collection: rec(coll), global: rec(globals) }, secrets);
  }, [environments, globals, collectionVars, collectionId]);

  const onSplitDrag = (e: ReactPointerEvent) => {
    const box = splitRef.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const move = (ev: PointerEvent) =>
      useUi.getState().set({ requestPaneRatio: Math.min(0.85, Math.max(0.15, (ev.clientY - box.top) / box.height)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <VariableContext.Provider value={lookup}>
      <div className="flex h-full flex-col">
        <TabBar />
        {tab ? (
          <div key={tab.id} ref={splitRef} className="flex min-h-0 flex-1 flex-col">
            <div style={{ height: `${ratio * 100}%` }} className="flex min-h-0 flex-col">
              <UrlBar
                request={tab.draft}
                onChange={(update) => updateDraft(tab.id, update)}
                sending={sending}
                onSend={() => void send(tab.id)}
                onCancel={() => cancel(tab.id)}
              />
              <div className="min-h-0 flex-1">
                <RequestEditor request={tab.draft} onChange={(update) => updateDraft(tab.id, update)} />
              </div>
            </div>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize response pane"
              onPointerDown={onSplitDrag}
              className="h-1 shrink-0 cursor-row-resize border-t border-border hover:bg-accent/40"
            />
            <div className="min-h-0 flex-1">
              <ResponsePane tabId={tab.id} />
            </div>
          </div>
        ) : (
          <Welcome />
        )}
      </div>
    </VariableContext.Provider>
  );
}
