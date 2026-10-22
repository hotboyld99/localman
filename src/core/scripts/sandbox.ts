import variant from '@jitl/quickjs-singlefile-cjs-release-sync';
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import type { TestResult } from '@shared/types/domain';
import PRELUDE from './prelude.js?raw';

export type ScriptPhase = 'prerequest' | 'test';

export interface ScriptVariables {
  local: Record<string, string>;
  environment: Record<string, string>;
  collection: Record<string, string>;
  global: Record<string, string>;
}

export interface ScriptRequest {
  method: string;
  url: string;
  headers: { key: string; value: string }[];
  /** Raw body text, when the body is raw. */
  body: string | null;
}

export interface ScriptResponse {
  code: number;
  statusText: string;
  headers: { key: string; value: string }[];
  body: string;
  /** ms */
  time: number;
  size: number;
}

export interface ScriptInput {
  phase: ScriptPhase;
  code: string;
  /** Shown in error messages, e.g. "Pre-request script (Collection: User API)". */
  label: string;
  variables: ScriptVariables;
  hasEnvironment: boolean;
  environmentName?: string;
  request: ScriptRequest;
  response?: ScriptResponse;
  info: { requestName: string; requestId: string };
}

/** Values set (string) or unset (null) in persisted scopes. */
export interface ScriptMutations {
  environment: Record<string, string | null>;
  collection: Record<string, string | null>;
  global: Record<string, string | null>;
}

export interface ScriptOutput {
  logs: { level: 'log' | 'info' | 'warn' | 'error'; message: string }[];
  tests: TestResult[];
  /** Variable state after the script (feeds the next script and the resolver). */
  variables: ScriptVariables;
  mutations: ScriptMutations;
  /** Present when a pre-request script changed the request. */
  request: ScriptRequest | null;
  error?: { message: string; line?: number };
}

export const SCRIPT_LIMITS = { timeoutMs: 5000, memoryBytes: 64 * 1024 * 1024 };

let modulePromise: Promise<QuickJSWASMModule> | undefined;
const quickjs = () => (modulePromise ??= newQuickJSWASMModuleFromVariant(variant));

function errorInfo(e: unknown, label: string): { message: string; line?: number } {
  const err = (e ?? {}) as { name?: string; message?: string; stack?: string; lineNumber?: number };
  const message = err.message === 'interrupted' ? `Script timed out after ${SCRIPT_LIMITS.timeoutMs / 1000} s` : `${err.name ?? 'Error'}: ${err.message ?? String(e)}`;
  const line = err.lineNumber ?? Number(new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(\\d+)`).exec(err.stack ?? '')?.[1] ?? NaN);
  return Number.isFinite(line) ? { message, line } : { message };
}

/**
 * Runs one user script in a fresh QuickJS context: no Node, no filesystem, no network, bounded by
 * time and memory. Input and output cross the boundary as JSON only.
 * ponytail: runs on the main thread with a 5 s deadline; move to a worker if long scripts matter.
 */
export async function runScript(input: ScriptInput): Promise<ScriptOutput> {
  const QuickJS = await quickjs();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(SCRIPT_LIMITS.memoryBytes);
  runtime.setMaxStackSize(1024 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + SCRIPT_LIMITS.timeoutMs));
  const vm = runtime.newContext();
  const { code: _code, ...rest } = input;
  let error: ScriptOutput['error'];
  try {
    vm.unwrapResult(vm.evalCode(`globalThis.__input = ${JSON.stringify({ ...rest })};`, 'input.js')).dispose();
    vm.unwrapResult(vm.evalCode(PRELUDE, 'prelude.js')).dispose();
    // The function wrapper keeps line numbers (code starts on line 1) and allows top-level `return`.
    const result = vm.evalCode(`(function () {${input.code}\n})();`, input.label);
    if (result.error) {
      error = errorInfo(vm.dump(result.error), input.label);
      result.error.dispose();
    } else result.value.dispose();
    // Settle async pm.test callbacks.
    const jobs = runtime.executePendingJobs();
    if (jobs.error) {
      error ??= errorInfo(vm.dump(jobs.error), input.label);
      jobs.error.dispose();
    }
    const outHandle = vm.unwrapResult(vm.evalCode('JSON.stringify(globalThis.__output)', 'output.js'));
    const o = JSON.parse(vm.getString(outHandle)) as Omit<ScriptOutput, 'error'>;
    outHandle.dispose();
    return { logs: o.logs, tests: o.tests, mutations: o.mutations, request: o.request, variables: o.variables, ...(error ? { error } : {}) };
  } catch (e) {
    return {
      logs: [],
      tests: [],
      mutations: { environment: {}, collection: {}, global: {} },
      request: null,
      variables: input.variables,
      error: errorInfo(e, input.label),
    };
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}
