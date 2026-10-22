import { resolveInheritedAuth } from '@core/http/auth';
import { prepareForCodegen } from '@core/codegen/prepare';
import { DEFAULT_OPTIONS } from '@core/codegen/types';
import { findGenerator, generators } from '@core/codegen/registry';
import { resolveRequest } from '@core/variables/variable-resolver';
import type { CodegenLanguage } from '@shared/ipc/contract';
import type { HttpRequest } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import type { EnvironmentService } from './environment-service';
import type { WorkspaceService } from './workspace-service';

/** Code snippets and "Copy as cURL". Runs in main so variable values (secrets) are read from the DB here. */
export class CodegenService {
  constructor(private readonly deps: { workspace: WorkspaceService; environments: EnvironmentService }) {}

  languages(): CodegenLanguage[] {
    return generators.map(({ id, name, language }) => ({ id, name, language }));
  }

  async generate(draft: HttpRequest, generatorId: string, options: { resolveVariables: boolean }): Promise<string> {
    const generator = findGenerator(generatorId);
    if (!generator) throw { code: 'VALIDATION_ERROR', message: `Unknown language ${generatorId}` } satisfies AppError;
    this.deps.workspace.validateRequest(draft);
    const auth = resolveInheritedAuth(draft.auth, await this.deps.workspace.authChain(draft.collectionId, draft.folderId));
    let request = { ...draft, auth };
    if (options?.resolveVariables) request = resolveRequest(request, (await this.deps.environments.scopesFor(draft.collectionId)).scopes).request;
    return generator.generate(prepareForCodegen(request, request.auth), DEFAULT_OPTIONS);
  }
}
