import type { VariableScopes } from '@core/variables/variable-resolver';
import type { Environment, Id, Variable } from '@shared/types/domain';
import type { AppError } from '@shared/types/errors';
import type { Database } from '../database/connection';
import { VariableRepository } from '../database/repositories/variable-repository';
import type { SecretCipher } from '../security/secrets';

const invalid = (message: string): AppError => ({ code: 'VALIDATION_ERROR', message });

function cleanVariables(vars: unknown): Variable[] {
  if (!Array.isArray(vars)) throw invalid('Variables must be a list');
  return vars
    .filter((v): v is Variable => typeof v?.key === 'string' && v.key.trim() !== '')
    .map((v) => ({ id: v.id, key: v.key.trim(), value: String(v.value ?? ''), enabled: v.enabled !== false, isSecret: !!v.isSecret }));
}

const toRecord = (vars: Variable[]) => Object.fromEntries(vars.filter((v) => v.enabled).map((v) => [v.key, v.value]));

/** Environments, global variables and collection variables. Secret values are encrypted at rest. */
export class EnvironmentService {
  private readonly repo: VariableRepository;

  constructor(
    private readonly database: Database,
    private readonly cipher: SecretCipher,
  ) {
    this.repo = new VariableRepository(database.db);
  }

  private seal = (vars: Variable[]) => vars.map((v) => (v.isSecret ? { ...v, value: this.cipher.encrypt(v.value) } : v));
  private open = (vars: Variable[]) => vars.map((v) => (v.isSecret ? { ...v, value: this.cipher.decrypt(v.value) } : v));

  async list(): Promise<Environment[]> {
    return (await this.repo.listEnvironments()).map((e) => ({ ...e, variables: this.open(e.variables) }));
  }

  async create(name: string, variables: Variable[] = []): Promise<Id> {
    const clean = String(name ?? '').trim();
    if (!clean) throw invalid('Name is required');
    const id = crypto.randomUUID();
    const sortOrder = (await this.repo.listEnvironments()).length;
    await this.database.db.transaction(async () => {
      await this.repo.insertEnvironment({ id, name: clean, sortOrder, now: Date.now() });
      await this.repo.replaceEnvironmentVariables(id, this.seal(cleanVariables(variables)));
    });
    return id;
  }

  async update(id: Id, patch: { name?: string; variables?: Variable[] }): Promise<void> {
    await this.database.db.transaction(async () => {
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw invalid('Name is required');
        await this.repo.renameEnvironment(id, name, Date.now());
      }
      if (patch.variables) await this.repo.replaceEnvironmentVariables(id, this.seal(cleanVariables(patch.variables)));
    });
  }

  async duplicate(id: Id): Promise<Id> {
    const src = (await this.list()).find((e) => e.id === id);
    if (!src) throw { code: 'NOT_FOUND', message: 'Environment not found' } satisfies AppError;
    return this.create(`${src.name} Copy`, src.variables);
  }

  remove(id: Id): Promise<void> {
    return this.repo.deleteEnvironment(id);
  }

  setActive(id: Id | null): Promise<void> {
    return this.database.db.transaction(() => this.repo.setActive(id));
  }

  /** Restore → Replace: removes all environments and globals. */
  deleteAll(): void {
    this.database.raw.exec('DELETE FROM environments; DELETE FROM global_variables;');
  }

  async globals(): Promise<Variable[]> {
    return this.open(await this.repo.globals());
  }

  async saveGlobals(vars: Variable[]): Promise<void> {
    await this.database.db.transaction(() => this.repo.replaceGlobals(this.seal(cleanVariables(vars))));
  }

  async collectionVariables(collectionId: Id): Promise<Variable[]> {
    return this.open(await this.repo.collectionVariables(collectionId));
  }

  async saveCollectionVariables(collectionId: Id, vars: Variable[]): Promise<void> {
    await this.database.db.transaction(() => this.repo.replaceCollectionVariables(collectionId, this.seal(cleanVariables(vars))));
  }

  /**
   * Persists variables set/unset by scripts. Existing variables keep their secret/enabled flags;
   * new ones are plain and enabled. Returns true when anything changed.
   */
  async applyMutations(m: { environment: Record<string, string | null>; collection: Record<string, string | null>; global: Record<string, string | null> }, collectionId: Id | null): Promise<boolean> {
    const apply = (vars: Variable[], changes: Record<string, string | null>): Variable[] | null => {
      const keys = Object.keys(changes);
      if (!keys.length) return null;
      let next = [...vars];
      for (const key of keys) {
        const value = changes[key];
        if (value === null || value === undefined) next = next.filter((v) => v.key !== key);
        else if (next.some((v) => v.key === key)) next = next.map((v) => (v.key === key ? { ...v, value, enabled: true } : v));
        else next.push({ id: crypto.randomUUID(), key, value, enabled: true, isSecret: false });
      }
      return next;
    };
    let changed = false;
    const active = (await this.list()).find((e) => e.isActive);
    const env = active && apply(active.variables, m.environment);
    if (active && env) {
      await this.update(active.id, { variables: env });
      changed = true;
    }
    const coll = collectionId ? apply(await this.collectionVariables(collectionId), m.collection) : null;
    if (collectionId && coll) {
      await this.saveCollectionVariables(collectionId, coll);
      changed = true;
    }
    const globals = apply(await this.globals(), m.global);
    if (globals) {
      await this.saveGlobals(globals);
      changed = true;
    }
    return changed;
  }

  /** Variables for resolving a request, plus the values of secret ones (for redaction in logs/history). */
  async scopesFor(
    collectionId: Id | null,
  ): Promise<{ scopes: Required<Omit<VariableScopes, 'local'>>; secrets: string[]; environmentName?: string }> {
    const active = (await this.list()).find((e) => e.isActive);
    const collection = collectionId ? await this.collectionVariables(collectionId) : [];
    const globals = await this.globals();
    const all = [...(active?.variables ?? []), ...collection, ...globals];
    return {
      scopes: { environment: toRecord(active?.variables ?? []), collection: toRecord(collection), global: toRecord(globals) },
      secrets: all.filter((v) => v.isSecret && v.enabled && v.value).map((v) => v.value),
      ...(active ? { environmentName: active.name } : {}),
    };
  }
}
