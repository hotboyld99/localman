import { runScript, type ScriptMutations, type ScriptPhase, type ScriptRequest, type ScriptResponse, type ScriptVariables } from '@core/scripts/sandbox';
import type { ConsoleEntry, HttpRequest, RequestScripts, TestResult } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import { redactValues } from '../security/redact';
import type { EnvironmentService } from './environment-service';
import type { WorkspaceService } from './workspace-service';

/** State shared by the pre-request and post-response phases of one send. */
export interface ScriptSession {
  chain: { label: string; scripts: RequestScripts }[];
  variables: ScriptVariables;
  environmentName?: string;
  secrets: string[];
  /** Any variable persisted by a script (the renderer reloads its copies). */
  changed: boolean;
}

const PHASE_LABEL: Record<ScriptPhase, string> = { prerequest: 'Pre-request script', test: 'Post-response script' };

function toScriptRequest(r: HttpRequest): ScriptRequest {
  return {
    method: r.method,
    url: r.url,
    headers: r.headers.filter((h) => h.enabled && h.key).map((h) => ({ key: h.key, value: h.value })),
    body: r.body.type === 'raw' ? r.body.content : null,
  };
}

/** Applies what a pre-request script changed (URL, method, headers, raw body). */
function applyScriptRequest(r: HttpRequest, s: ScriptRequest): HttpRequest {
  const method = (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const).find((m) => m === s.method) ?? r.method;
  return {
    ...r,
    method,
    url: s.url,
    headers: s.headers.map((h) => ({ id: crypto.randomUUID(), key: h.key, value: h.value, enabled: true })),
    body: r.body.type === 'raw' && s.body !== null ? { ...r.body, content: s.body } : r.body,
  };
}

const empty = (): ScriptMutations => ({ environment: {}, collection: {}, global: {} });
const hasAny = (m: ScriptMutations) => Object.keys(m.environment).length + Object.keys(m.collection).length + Object.keys(m.global).length > 0;

/** Runs collection → folder → request scripts in QuickJS and persists the variables they set. */
export class ScriptRunner {
  constructor(private readonly deps: { workspace: WorkspaceService; environments: EnvironmentService }) {}

  async begin(draft: HttpRequest): Promise<ScriptSession> {
    const { scopes, secrets, environmentName } = await this.deps.environments.scopesFor(draft.collectionId);
    const chain = [...(await this.deps.workspace.scriptChain(draft.collectionId, draft.folderId)), { label: 'Request', scripts: draft.scripts }];
    return { chain, variables: { local: {}, ...scopes }, environmentName, secrets, changed: false };
  }

  hasScripts(session: ScriptSession, phase: ScriptPhase): boolean {
    return session.chain.some((c) => (phase === 'prerequest' ? c.scripts.preRequest : c.scripts.tests)?.trim());
  }

  /**
   * Runs one phase. Pre-request errors throw SCRIPT_ERROR (the request is not sent); post-response
   * errors become a failed test so the response is still shown.
   */
  async run(
    session: ScriptSession,
    phase: ScriptPhase,
    draft: HttpRequest,
    say: (level: ConsoleEntry['level'], message: string) => void,
    response?: ScriptResponse,
  ): Promise<{ request: HttpRequest; tests: TestResult[] }> {
    let request = draft;
    const tests: TestResult[] = [];
    const mutations = empty();
    let failure: AppError | undefined;
    const lines: string[] = [];
    const emit = (level: ConsoleEntry['level'], message: string) => {
      lines.push(message);
      say(level, message);
    };

    for (const { label, scripts } of session.chain) {
      const code = phase === 'prerequest' ? scripts.preRequest : scripts.tests;
      if (!code?.trim()) continue;
      const name = `${PHASE_LABEL[phase]} (${label})`;
      const out = await runScript({
        phase,
        code,
        label: name,
        variables: session.variables,
        hasEnvironment: !!session.environmentName,
        ...(session.environmentName ? { environmentName: session.environmentName } : {}),
        request: toScriptRequest(request),
        ...(response ? { response } : {}),
        info: { requestName: draft.name, requestId: draft.id },
      });
      // Script output is user-visible; keep known secret values out of it.
      for (const l of out.logs) emit(l.level, redactValues(l.message, session.secrets));
      session.variables = out.variables;
      for (const scope of ['environment', 'collection', 'global'] as const) Object.assign(mutations[scope], out.mutations[scope]);
      if (out.request) request = applyScriptRequest(request, out.request);
      tests.push(...out.tests);
      if (out.error) {
        const where = `${name}${out.error.line ? `, line ${out.error.line}` : ''}`;
        emit('error', `${where}: ${out.error.message}`);
        if (phase === 'test') tests.push({ name: `${where}`, passed: false, error: out.error.message });
        else {
          // The response pane shows details; include the script's console output there.
          failure = { code: 'SCRIPT_ERROR', message: `${PHASE_LABEL[phase]} failed: ${out.error.message}`, details: lines.join('\n') };
          break;
        }
      }
    }

    if (!draft.collectionId && Object.keys(mutations.collection).length) {
      say('warn', 'pm.collectionVariables.set ignored: save the request in a collection first');
    }
    if (hasAny(mutations) && (await this.deps.environments.applyMutations(mutations, draft.collectionId))) {
      session.changed = true;
      session.secrets = (await this.deps.environments.scopesFor(draft.collectionId)).secrets;
    }
    if (failure) throw failure;
    return { request, tests };
  }
}
