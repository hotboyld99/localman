import { classifyRequestError } from '@core/http/errors';
import { executeRequest } from '@core/http/http-client';
import { buildRequest } from '@core/http/request-builder';
import { resolveInheritedAuth } from '@core/http/auth';
import { resolveRequest } from '@core/variables/variable-resolver';
import type { ConsoleEntry, HttpRequest, HttpResponse, RequestSettings } from '@shared/types/domain';
import { toAppError, type AppError } from '@shared/types/errors';
import { redactHeaders, redactUrl } from '../security/redact';
import type { EnvironmentService } from './environment-service';
import type { HistoryService } from './history-service';
import { ScriptRunner } from './script-runner';
import type { SettingsService } from './settings-service';
import { logger } from './logger';
import type { TempFiles } from './temp-files';
import type { WorkspaceService } from './workspace-service';


/** Bodies above this are not inlined into the IPC response (renderer reads them on demand). */
const INLINE_LIMIT_BYTES = 5 * 1024 * 1024;
/** Post-response scripts see at most this much of a body kept in a temp file. */
const SCRIPT_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

interface Deps {
  workspace: WorkspaceService;
  environments: EnvironmentService;
  history: HistoryService;
  temp: TempFiles;
  settings: SettingsService;
  userAgent: string;
}

const pairs = (list: [string, string][]) => list.map(([key, value]) => ({ key, value }));

/**
 * Send flow: pre-request scripts → resolve auth inheritance → resolve variables → build → execute →
 * post-response scripts → history → response.
 */
export class HttpService {
  private readonly inflight = new Map<string, AbortController>();
  private readonly scripts: ScriptRunner;

  constructor(private readonly deps: Deps) {
    this.scripts = new ScriptRunner({ workspace: deps.workspace, environments: deps.environments });
  }

  cancel(sendId: string): void {
    this.inflight.get(sendId)?.abort();
  }

  async send(draft: HttpRequest, sendId: string): Promise<HttpResponse> {
    const { workspace, temp } = this.deps;
    workspace.validateRequest(draft);
    const startedAt = Date.now();
    const log: ConsoleEntry[] = [];
    const say = (level: ConsoleEntry['level'], message: string) => log.push({ level, message, at: Date.now() });

    const session = await this.scripts.begin(draft);
    // A pre-request script error stops here with SCRIPT_ERROR; nothing is sent or recorded.
    const prepared = (await this.scripts.run(session, 'prerequest', draft, say)).request;
    const secrets = session.secrets;
    const auth = resolveInheritedAuth(prepared.auth, await workspace.authChain(draft.collectionId, draft.folderId));
    const { request, unresolved } = resolveRequest({ ...prepared, auth }, session.variables);
    if (unresolved.length) say('warn', `Unresolved variables: ${unresolved.join(', ')}`);

    // Global defaults from Settings; per-request settings override them.
    const app = await this.deps.settings.get();
    const defaults: Required<RequestSettings> = {
      timeoutMs: app.requestTimeoutMs,
      followRedirects: app.followRedirects,
      maxRedirects: app.maxRedirects,
      verifySsl: app.verifySsl,
    };
    const settings = { ...defaults, ...stripUndefined(draft.settings) };
    const controller = new AbortController();
    this.inflight.set(sendId, controller);
    let displayUrl = redactUrl(request.url, secrets);

    try {
      // An undefined variable in scheme/host would otherwise surface as a confusing DNS error.
      const authority = request.url.trim().replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[/?#]/)[0] ?? '';
      const inHost = unresolved.filter((n) => authority.includes(n));
      if (inHost.length) {
        throw { code: 'VARIABLE_ERROR', message: `Undefined variable in URL: ${inHost.map((n) => `{{${n}}}`).join(', ')}` } satisfies AppError;
      }
      const exec = buildRequest(request, { userAgent: this.deps.userAgent, auth: request.auth });
      displayUrl = redactUrl(exec.url, secrets);
      say('info', `${exec.method} ${displayUrl}`);
      for (const [k, v] of redactHeaders(exec.headers, secrets)) say('log', `  ${k}: ${v}`);

      const res = await executeRequest(exec, {
        ...settings,
        inlineLimitBytes: INLINE_LIMIT_BYTES,
        tempDir: temp.dir,
        signal: controller.signal,
      });
      for (const r of res.redirects) say('info', `↪ Redirected to ${redactUrl(r, secrets)}`);
      say('info', `${res.status} ${res.statusText} · ${res.timings.total} ms · ${res.sizeBytes} B`);

      let tests: HttpResponse['tests'] = [];
      if (this.scripts.hasScripts(session, 'test')) {
        const body =
          res.body.kind === 'text'
            ? res.body.text
            : res.body.binary
              ? ''
              : new TextDecoder().decode((await temp.read(res.body.tempId, SCRIPT_BODY_LIMIT_BYTES)).data);
        const scriptResponse = { code: res.status, statusText: res.statusText, headers: pairs(res.headers), body, time: res.timings.total, size: res.sizeBytes };
        tests = (await this.scripts.run(session, 'test', prepared, say, scriptResponse)).tests;
      }

      const response: HttpResponse = {
        status: res.status,
        statusText: res.statusText,
        headers: pairs(res.headers),
        contentType: res.contentType,
        body: res.body.kind === 'text' ? res.body : { kind: 'file', tempId: res.body.tempId, binary: res.body.binary },
        sizeBytes: res.sizeBytes,
        timings: res.timings,
        url: redactUrl(res.sent.url, secrets),
        redirects: res.redirects.map((r) => redactUrl(r, secrets)),
        tests,
        console: log,
        unresolved,
        variablesChanged: session.changed,
      };
      await this.record(draft, displayUrl, startedAt, {
        statusCode: res.status,
        durationMs: res.timings.total,
        responseMeta: { sizeBytes: res.sizeBytes, headers: pairs(redactHeaders(res.headers, secrets)) },
      });
      return response;
    } catch (err) {
      let error: AppError = isAppError(err) ? err : classifyRequestError(err, request.url);
      const inUrl = unresolved.filter((n) => draft.url.includes(n));
      if (error.code === 'INVALID_URL' && inUrl.length) {
        error = { code: 'VARIABLE_ERROR', message: `Undefined variable in URL: ${inUrl.map((n) => `{{${n}}}`).join(', ')}`, details: error.details };
      }
      if (error.code !== 'REQUEST_CANCELLED') {
        logger.warn(`Request failed: ${error.code} ${error.details ?? ''}`);
        await this.record(draft, displayUrl, startedAt, {
          statusCode: null,
          durationMs: Date.now() - startedAt,
          responseMeta: { error: { code: error.code, message: error.message } },
        });
      }
      throw error;
    } finally {
      this.inflight.delete(sendId);
    }
  }

  private async record(
    draft: HttpRequest,
    url: string,
    createdAt: number,
    result: { statusCode: number | null; durationMs: number; responseMeta: NonNullable<Parameters<HistoryService['record']>[0]['responseMeta']> },
  ): Promise<void> {
    try {
      await this.deps.history.record({ id: crypto.randomUUID(), method: draft.method, url, request: draft, createdAt, ...result });
    } catch (err) {
      logger.error(`Saving history failed: ${toAppError(err).details ?? ''}`);
    }
  }
}

function isAppError(err: unknown): err is AppError {
  return typeof err === 'object' && err !== null && 'code' in err && 'message' in err && !(err instanceof Error);
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
