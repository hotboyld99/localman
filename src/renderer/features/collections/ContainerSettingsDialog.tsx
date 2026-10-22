import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { NodeRef } from '@shared/ipc/contract';
import type { RequestAuth, RequestScripts, Variable } from '@shared/types/domain';
import { Button, Modal } from '../../components/Modal';
import { useEnvironments } from '../../stores/environment-store';
import { showError } from '../../stores/toast-store';
import { useWorkspace } from '../../stores/workspace-store';
import { VariablesTable } from '../environments/VariablesTable';
import { AuthEditor } from '../requests/AuthEditor';
import { ScriptsEditor } from '../scripts/ScriptsEditor';

export const useContainerDialog = create<{ target: NodeRef | null; open(ref: NodeRef): void; close(): void }>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));

/** Collection settings (variables + auth) or folder settings (auth). */
export function ContainerSettingsDialog() {
  const target = useContainerDialog((s) => s.target);
  return target ? <Settings key={`${target.kind}:${target.id}`} target={target} /> : null;
}

function Settings({ target }: { target: NodeRef }) {
  const close = useContainerDialog((s) => s.close);
  const node = useWorkspace((s) => s.nodes.get(target.id));
  const isCollection = target.kind === 'collection';
  const [auth, setAuth] = useState<RequestAuth | null>(null);
  const [vars, setVars] = useState<Variable[] | null>(null);
  const [scripts, setScripts] = useState<RequestScripts | null>(null);
  const [section, setSection] = useState<'variables' | 'auth' | 'scripts'>(isCollection ? 'variables' : 'auth');

  useEffect(() => {
    window.api.nodes.getAuth(target).then(setAuth, showError);
    window.api.nodes.getScripts(target).then(setScripts, showError);
    if (target.kind === 'collection') window.api.variables.collection(target.id).then(setVars, showError);
  }, [target]);

  if (!node) return null;

  const save = async () => {
    try {
      if (auth) await window.api.nodes.setAuth(target, auth);
      if (scripts) await window.api.nodes.setScripts(target, scripts);
      if (isCollection && vars) await useEnvironments.getState().saveCollection(target.id, vars);
      close();
    } catch (err) {
      showError(err);
    }
  };

  return (
    <Modal
      title={`${node.name} settings`}
      width={760}
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div role="tablist" className="mb-3 flex gap-4 border-b border-border text-xs">
          {(isCollection ? (['variables', 'auth', 'scripts'] as const) : (['auth', 'scripts'] as const)).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={section === s}
              onClick={() => setSection(s)}
              className={`-mb-px border-b-2 pb-2 capitalize ${section === s ? 'border-accent' : 'border-transparent text-muted'}`}
            >
              {s}
            </button>
          ))}
      </div>
      <div className="h-[45vh] overflow-auto">
        {section === 'variables' && vars && <VariablesTable label="Collection variable" vars={vars} onChange={setVars} />}
        {section === 'scripts' && scripts && <ScriptsEditor scripts={scripts} onChange={setScripts} />}
        {section === 'auth' && auth && (
          <>
            <p className="px-3 text-xs text-muted">Requests set to “Inherit from parent” use this auth.</p>
            <AuthEditor auth={auth} onChange={setAuth} />
          </>
        )}
      </div>
    </Modal>
  );
}
