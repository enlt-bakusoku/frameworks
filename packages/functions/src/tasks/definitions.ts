import type { MigrationCatalogEntry, TaskCatalogEntry } from '../lib/catalog';
import type { MigrationHandler, TaskHandler, TasksBinding } from './create-tasks-function';

export type TaskDefinition<T = unknown> = TaskCatalogEntry<T> & Pick<TaskHandler<T>, 'execute'>;

export type MigrationDefinition = Omit<MigrationCatalogEntry, 'reversible'> & MigrationHandler;

/** 管理画面用のカタログとワーカー用のハンドラを同じ定義から作る。 */
export function createTasksBinding(definitions: {
  tasks: readonly TaskDefinition<any>[];
  /** 適用順に並べる。戻せるかどうかは rollback の有無で決まる。 */
  migrations?: readonly MigrationDefinition[];
}) {
  const tasks: TaskCatalogEntry[] = [];
  const handlers: TasksBinding['handlers'][number][] = [];
  const migrations: MigrationCatalogEntry[] = [];
  const migrationHandlers: MigrationHandler[] = [];

  for (const { id, name, description, fields, schema, execute } of definitions.tasks) {
    tasks.push({ id, name, description, ...(fields ? { fields } : {}), ...(schema ? { schema } : {}) });
    handlers.push({ id, execute });
  }
  for (const { id, name, description, execute, rollback } of definitions.migrations ?? []) {
    const reversible = typeof rollback === 'function';
    migrations.push({ id, name, description, reversible });
    migrationHandlers.push({ id, execute, ...(reversible ? { rollback } : {}) });
  }
  return { tasks, handlers, migrations, migrationHandlers };
}
