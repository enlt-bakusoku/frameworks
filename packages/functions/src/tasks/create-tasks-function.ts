import { isDeepStrictEqual } from 'node:util';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onTaskDispatched, type TaskQueueFunction, type TaskQueueOptions } from 'firebase-functions/v2/tasks';
import {
  assertMigrationId,
  assertTaskFields,
  assertTaskId,
  parseTaskData,
  TaskRunError,
  type MigrationCatalogEntry,
  type TaskCatalogEntry,
} from '../lib/catalog';
import {
  ATTEMPT_LEASE_MS,
  claimExecution,
  continueMigrationPlan,
  ExecutionConflictError,
  extendAttemptLease,
  finishExecution,
  MAX_EXECUTION_ATTEMPTS,
  type ExecutionClaim,
  type ExecutionEnvelope,
} from './task-execution';

export class PermanentTaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentTaskError';
  }
}

export interface TaskContext<T = unknown> {
  data: T;
  /** 台帳と Cloud Tasks の ID。外部呼び出しの重複防止キーに使う。 */
  executionId: string;
  /** 予定時刻。即時実行は空文字。 */
  scheduledTime: string;
  /** 1 が初回。 */
  attempt: number;
  /** 0 が初回。 */
  retryCount: number;
}

export interface TaskResult {
  success: boolean;
  message: string;
  error?: string;
}

export interface TaskHandler<T = unknown> {
  id: string;
  execute: (context: TaskContext<T>) => Promise<TaskResult>;
}

export interface MigrationContext {
  executionId: string;
  migrationId: string;
  attempt: number;
  db: Firestore;
}

export interface MigrationResult {
  success: boolean;
  message: string;
  processedCount?: number;
  updatedCount?: number;
  error?: string;
}

export interface MigrationHandler {
  id: string;
  execute: (context: MigrationContext) => Promise<MigrationResult>;
  /** カタログで reversible のとき必須。成功すると適用済みの印を消す。 */
  rollback?: (context: MigrationContext) => Promise<MigrationResult>;
}

const DEFAULT_TASK_OPTIONS = {
  region: 'asia-northeast1',
  timeoutSeconds: 540,
  memory: '256MiB' as const,
  retryConfig: {
    maxAttempts: 10,
    minBackoffSeconds: 30,
  },
  rateLimits: {
    maxConcurrentDispatches: 80,
  },
};

export interface TasksOptions {
  region?: string;
  timeoutSeconds?: number;
  memory?: TaskQueueOptions['memory'];
  retryConfig?: TaskQueueOptions['retryConfig'];
  rateLimits?: TaskQueueOptions['rateLimits'];
}

export interface TasksBinding {
  tasks: readonly TaskCatalogEntry[];
  /** 引数の型はハンドラごとに違ってよい。 */
  handlers: readonly TaskHandler<any>[];
  migrations?: readonly MigrationCatalogEntry[];
  migrationHandlers?: readonly MigrationHandler[];
}

/**
 * カタログとハンドラを 1 つの `tasks` キューで受ける。
 * タイムアウト、メモリ、同時実行、再試行は種別をまたいで共有する。
 * 本文は executionId と kind だけを見てハンドラを選ぶ。
 */
export function createTasksFunction(
  binding: TasksBinding,
  options: TasksOptions = {},
): TaskQueueFunction<ExecutionEnvelope> {
  const tasks = indexCatalog('Task', binding.tasks, binding.handlers, assertTaskId);
  for (const task of binding.tasks) {
    assertTaskFields(task);
  }
  const migrations = indexCatalog(
    'Migration',
    binding.migrations ?? [],
    binding.migrationHandlers ?? [],
    assertMigrationId,
  );
  assertMigrationRollbacks(migrations);
  const migrationOrder = (binding.migrations ?? []).map((entry) => entry.id);

  const taskOptions: TaskQueueOptions = {
    region: options.region ?? DEFAULT_TASK_OPTIONS.region,
    timeoutSeconds: options.timeoutSeconds ?? DEFAULT_TASK_OPTIONS.timeoutSeconds,
    memory: options.memory ?? DEFAULT_TASK_OPTIONS.memory,
    retryConfig: options.retryConfig ?? DEFAULT_TASK_OPTIONS.retryConfig,
    rateLimits: options.rateLimits ?? DEFAULT_TASK_OPTIONS.rateLimits,
  };

  return onTaskDispatched(taskOptions, async (request) => {
    const delivery = readDelivery(request.data);
    if (!delivery) {
      logger.error('tasks invalid payload', { data: request.data });
      return;
    }

    const attempt = await claimExecution(delivery.executionId, migrationOrder);
    // 成功済みの再配信でも、次の版の登録が済んでいない場合に備えて計画の続行を試みる。
    if (!attempt) {
      await continueMigrationPlan(delivery.executionId, migrationOrder);
      return;
    }
    // 台帳に記録した依頼と配信内容が一致するときだけ実処理を開始する。
    if (!isDeepStrictEqual(attempt.request.payload, delivery.payload)) {
      await finishPermanent(attempt, delivery.executionId, 'Queue payload does not match the execution request');
      return;
    }

    const stopHeartbeat = startLeaseHeartbeat(delivery.executionId, attempt.attemptId);
    let message = '';
    try {
      message = await runAttempt(attempt, tasks, migrations);
    } catch (error) {
      if (error instanceof ExecutionConflictError) {
        throw error;
      }
      const detail = error instanceof Error ? error.message : 'Task failed';
      const retry = !(error instanceof PermanentTaskError) && attempt.attempts < MAX_EXECUTION_ATTEMPTS;
      const recorded = await finishExecution(
        delivery.executionId,
        attempt.attemptId,
        retry ? 'retrying' : 'failed',
        detail,
      );
      logger.error('Task execution failed', {
        executionId: delivery.executionId,
        attempt: attempt.attempts,
        attemptId: attempt.attemptId,
        retry,
        error,
      });
      if (retry || !recorded) {
        throw error;
      }
      return;
    } finally {
      stopHeartbeat();
    }

    const recorded = await finishExecution(delivery.executionId, attempt.attemptId, 'succeeded', message);
    if (!recorded) {
      throw new Error('Execution attempt is no longer current');
    }
    await continueMigrationPlan(delivery.executionId, migrationOrder);
  });
}

/** 台帳から取得した実行内容に対応するハンドラを呼び出して結果を返す。 */
async function runAttempt(
  attempt: ExecutionClaim,
  tasks: Indexed<TaskCatalogEntry, TaskHandler>,
  migrations: Indexed<MigrationCatalogEntry, MigrationHandler>,
): Promise<string> {
  const payload = attempt.request.payload;
  if (payload.kind === 'migration') {
    const handler = migrations.handlers.get(payload.migrationId);
    if (!handler) {
      throw new PermanentTaskError(`Migration ${payload.migrationId} is not registered`);
    }
    const direction = payload.direction === 'down' ? 'down' : 'up';
    const run = direction === 'down' ? handler.rollback : handler.execute;
    if (!run) {
      throw new PermanentTaskError(`Migration ${payload.migrationId} cannot be rolled back`);
    }
    logger.info('Migration attempt', {
      executionId: attempt.request.executionId,
      migrationId: payload.migrationId,
      direction,
      attempt: attempt.attempts,
      attemptId: attempt.attemptId,
    });
    const result = await run({
      executionId: attempt.request.executionId,
      migrationId: payload.migrationId,
      attempt: attempt.attempts,
      db: getFirestore(),
    });
    if (!result.success) {
      throw new Error(result.error ?? result.message);
    }
    return result.message;
  }

  const spec = tasks.specs.get(payload.taskType);
  const handler = tasks.handlers.get(payload.taskType);
  if (!spec || !handler) {
    throw new PermanentTaskError(`Task type ${payload.taskType} is not registered`);
  }
  let data: unknown;
  try {
    data = parseTaskData(spec, payload.data);
  } catch (error) {
    const message = error instanceof TaskRunError || error instanceof Error
      ? error.message
      : 'Task arguments failed validation';
    throw new PermanentTaskError(message);
  }
  logger.info('Task attempt', {
    executionId: attempt.request.executionId,
    taskType: payload.taskType,
    attempt: attempt.attempts,
    attemptId: attempt.attemptId,
  });
  const result = await handler.execute({
    data,
    executionId: attempt.request.executionId,
    scheduledTime: attempt.request.scheduleTime ?? '',
    attempt: attempt.attempts,
    retryCount: attempt.attempts - 1,
  });
  if (!result.success) {
    throw new Error(result.error ?? result.message);
  }
  return result.message;
}

/** 再試行できない失敗を台帳とログに記録する。 */
async function finishPermanent(attempt: ExecutionClaim, executionId: string, detail: string) {
  await finishExecution(executionId, attempt.attemptId, 'failed', detail);
  logger.error('Task execution failed', {
    executionId,
    attempt: attempt.attempts,
    attemptId: attempt.attemptId,
    retry: false,
    error: detail,
  });
}

/** 実行中の試行の有効期限を定期的に延長し、延長を止める関数を返す。 */
function startLeaseHeartbeat(executionId: string, attemptId: string) {
  const timer = setInterval(() => {
    void extendAttemptLease(executionId, attemptId).catch((error) => {
      logger.warn('Execution lease could not be extended', { executionId, error });
    });
  }, Math.floor(ATTEMPT_LEASE_MS / 3));
  if (typeof timer === 'object' && timer && 'unref' in timer) {
    (timer as { unref: () => void }).unref();
  }
  return () => clearInterval(timer);
}

/** キューの本文を検証し、実行 ID と処理に必要なデータを取り出す。 */
function readDelivery(value: unknown): { executionId: string; payload: ExecutionClaim['request']['payload'] } | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const body = value as Partial<ExecutionEnvelope>;
  if (typeof body.executionId !== 'string' || body.executionId.trim() === '') {
    return undefined;
  }
  if (body.kind === 'task' && typeof body.taskType === 'string' && 'data' in body) {
    return {
      executionId: body.executionId,
      payload: { kind: 'task', taskType: body.taskType, data: body.data },
    };
  }
  if (body.kind === 'migration' && typeof body.migrationId === 'string') {
    const direction = body.direction === 'down' ? 'down' : body.direction === 'up' ? 'up' : undefined;
    const targetId = typeof body.targetId === 'string' ? body.targetId : undefined;
    const planId = typeof body.planId === 'string' && body.planId !== '' ? body.planId : undefined;
    return {
      executionId: body.executionId,
      payload: {
        kind: 'migration',
        migrationId: body.migrationId,
        ...(direction ? { direction } : {}),
        ...(targetId !== undefined ? { targetId } : {}),
        ...(planId ? { planId } : {}),
      },
    };
  }
  return undefined;
}

interface Indexed<TSpec, THandler> {
  specs: Map<string, TSpec>;
  handlers: Map<string, THandler>;
}

/** カタログの可逆設定とハンドラのロールバック実装が一致するか検証する。 */
function assertMigrationRollbacks(migrations: Indexed<MigrationCatalogEntry, MigrationHandler>) {
  for (const [id, spec] of migrations.specs) {
    const handler = migrations.handlers.get(id);
    const reversible = spec.reversible === true;
    const hasRollback = typeof handler?.rollback === 'function';
    if (reversible !== hasRollback) {
      throw new Error(`Migration ${id} rollback does not match the catalog`);
    }
  }
}

/** 定義とハンドラが ID ごとに一対一で対応することを検証し、検索用のマップを作る。 */
function indexCatalog<TSpec extends { id: string }, THandler extends { id: string }>(
  label: string,
  catalog: readonly TSpec[],
  handlers: readonly THandler[],
  assertId: (id: string) => void,
): Indexed<TSpec, THandler> {
  const specs = new Map<string, TSpec>();
  for (const entry of catalog) {
    assertId(entry.id);
    if (specs.has(entry.id)) {
      throw new Error(`Duplicate ${label.toLowerCase()} id: ${entry.id}`);
    }
    specs.set(entry.id, entry);
  }
  const bound = new Map<string, THandler>();
  for (const handler of handlers) {
    assertId(handler.id);
    if (!specs.has(handler.id)) {
      throw new Error(`${label} handler ${handler.id} is not in the catalog`);
    }
    if (bound.has(handler.id)) {
      throw new Error(`Duplicate ${label.toLowerCase()} handler: ${handler.id}`);
    }
    bound.set(handler.id, handler);
  }
  for (const id of specs.keys()) {
    if (!bound.has(id)) {
      throw new Error(`${label} ${id} has no handler`);
    }
  }
  return { specs, handlers: bound };
}
