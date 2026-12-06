import {
  parseTaskData,
  summarizeSchedules as summarizeScheduleDefinitions,
  type MigrationCatalogEntry,
  type TaskCatalogEntry,
} from '../lib/catalog';

export {
  assertCloudTaskId,
  prepareTaskRun,
  summarizeMigrations,
  summarizeTasks,
  TaskRunError,
  type MigrationCatalogEntry,
  type MigrationSummary,
  type PreparedTaskRun,
  type ScheduleSummary,
  type TaskCatalogEntry,
  type TaskSummary,
} from '../lib/catalog';
import {
  buildEnqueueOptions,
  buildTaskId,
  resolveDispatchDeadline,
  TASK_IMMEDIATE_THRESHOLD_MS,
  TASKS_FUNCTION_NAME,
  TASKS_REGION,
  tasksQueueResourceName,
  type TaskQueueTarget,
} from './task-queue';
import {
  enqueueExecution,
  enqueueMigrationPlan,
  latestExecutions as latestExecutionSummaries,
  listMigrationStates as readMigrationStates,
  type ExecutionRequest,
  type ExecutionSource,
} from './task-execution';

export {
  cancelExecution,
  EXECUTION_STATUS_LABELS,
  ExecutionConflictError,
  getMigrationPlanStatus,
  listExecutions,
  MIGRATIONS_COLLECTION,
  resolveStalledMigrationPlan,
  subjectName,
  TASK_EXECUTIONS_COLLECTION,
  type ExecutionSource,
  type ExecutionStatus,
  type ExecutionSummary,
  type MigrationPlanStatus,
} from './task-execution';

export {
  buildEnqueueOptions,
  buildTaskId,
  resolveDispatchDeadline,
  TASK_IMMEDIATE_THRESHOLD_MS,
  TASKS_FUNCTION_NAME,
  TASKS_REGION,
  tasksQueueResourceName,
  type TaskQueueTarget,
};

/** スケジュールの定義から対象タスクに関連する一覧情報を作る。 */
export function summarizeSchedules(
  definitions: Parameters<typeof summarizeScheduleDefinitions>[0],
): ReturnType<typeof summarizeScheduleDefinitions> {
  return summarizeScheduleDefinitions(definitions);
}

/** 各対象の直近の実行情報を台帳から取得する。 */
export function latestExecutions(
  kind: Parameters<typeof latestExecutionSummaries>[0],
  subjectIds: Parameters<typeof latestExecutionSummaries>[1],
): ReturnType<typeof latestExecutionSummaries> {
  return latestExecutionSummaries(kind, subjectIds);
}

/** 指定した版の適用状態を台帳から取得する。 */
export function listMigrationStates(
  ids: Parameters<typeof readMigrationStates>[0],
): ReturnType<typeof readMigrationStates> {
  return readMigrationStates(ids);
}

export interface EnqueueTaskInput<T = unknown> {
  catalog: readonly TaskCatalogEntry[];
  executionId: string;
  taskType: string;
  data?: T;
  /** 省略は即時実行。タイムゾーン付きの時刻を渡す。 */
  scheduleTime?: Date;
  source: ExecutionSource;
  actorUid?: string;
}

export interface EnqueueMigrationInput {
  catalog: readonly MigrationCatalogEntry[];
  executionId: string;
  /** 到達点。down で空文字は未適用まで戻す。 */
  targetId: string;
  /** 省略は適用。 */
  direction?: 'up' | 'down';
  actorUid?: string;
}

/** カタログのスキーマで検証してから、共通キューへ積む。 */
export async function enqueueTask<T>(input: EnqueueTaskInput<T>) {
  const task = input.catalog.find((item) => item.id === input.taskType);
  if (!task) {
    throw new TypeError(`Task ${input.taskType} is not registered`);
  }
  const data = parseTaskData(task, input.data);
  const request: ExecutionRequest = {
    executionId: input.executionId,
    source: input.source,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    ...(input.scheduleTime ? { scheduleTime: input.scheduleTime } : {}),
    payload: { kind: 'task', taskType: task.id, data },
  };
  return enqueueExecution(request);
}

/** 管理画面からのマイグレーション。適用済みの次、または指定位置より後を、先頭の1件だけ積む。 */
export async function enqueueMigration(input: EnqueueMigrationInput) {
  return enqueueMigrationPlan(input);
}
