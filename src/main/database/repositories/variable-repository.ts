import { asc, eq } from 'drizzle-orm';
import type { Environment, Variable } from '@shared/types/domain';
import type { Db } from '../connection';
import { collectionVariables, environments, environmentVariables, globalVariables } from '../schema';

type VarRow = typeof globalVariables.$inferSelect;
const toVar = (r: VarRow): Variable => ({ id: r.id, key: r.key, value: r.value, enabled: r.enabled, isSecret: r.isSecret });
const rows = (vars: Variable[]) =>
  vars.map((v, i) => ({ id: crypto.randomUUID(), key: v.key, value: v.value, enabled: v.enabled, isSecret: v.isSecret, sortOrder: i }));

/** Environments plus the three variable tables (environment, collection, global). Values are stored as given. */
export class VariableRepository {
  constructor(private readonly db: Db) {}

  async listEnvironments(): Promise<Environment[]> {
    const envs = await this.db.select().from(environments).orderBy(asc(environments.sortOrder), asc(environments.createdAt));
    const vars = await this.db.select().from(environmentVariables).orderBy(asc(environmentVariables.sortOrder));
    return envs.map((e) => ({
      id: e.id,
      name: e.name,
      isActive: e.isActive,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      variables: vars.filter((v) => v.environmentId === e.id).map(toVar),
    }));
  }

  async insertEnvironment(env: { id: string; name: string; sortOrder: number; now: number }): Promise<void> {
    await this.db.insert(environments).values({ id: env.id, name: env.name, sortOrder: env.sortOrder, createdAt: env.now, updatedAt: env.now });
  }

  async renameEnvironment(id: string, name: string, now: number): Promise<void> {
    await this.db.update(environments).set({ name, updatedAt: now }).where(eq(environments.id, id));
  }

  async deleteEnvironment(id: string): Promise<void> {
    await this.db.delete(environments).where(eq(environments.id, id));
  }

  async setActive(id: string | null): Promise<void> {
    await this.db.update(environments).set({ isActive: false });
    if (id) await this.db.update(environments).set({ isActive: true }).where(eq(environments.id, id));
  }

  async replaceEnvironmentVariables(environmentId: string, vars: Variable[]): Promise<void> {
    await this.db.delete(environmentVariables).where(eq(environmentVariables.environmentId, environmentId));
    if (vars.length) await this.db.insert(environmentVariables).values(rows(vars).map((r) => ({ ...r, environmentId })));
  }

  async globals(): Promise<Variable[]> {
    return (await this.db.select().from(globalVariables).orderBy(asc(globalVariables.sortOrder))).map(toVar);
  }

  async replaceGlobals(vars: Variable[]): Promise<void> {
    await this.db.delete(globalVariables);
    if (vars.length) await this.db.insert(globalVariables).values(rows(vars));
  }

  async collectionVariables(collectionId: string): Promise<Variable[]> {
    const list = await this.db
      .select()
      .from(collectionVariables)
      .where(eq(collectionVariables.collectionId, collectionId))
      .orderBy(asc(collectionVariables.sortOrder));
    return list.map(toVar);
  }

  async replaceCollectionVariables(collectionId: string, vars: Variable[]): Promise<void> {
    await this.db.delete(collectionVariables).where(eq(collectionVariables.collectionId, collectionId));
    if (vars.length) await this.db.insert(collectionVariables).values(rows(vars).map((r) => ({ ...r, collectionId })));
  }
}
