import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { getFunctions } from 'firebase-admin/functions';
import {
  FieldValue,
  getFirestore,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  assertCloudTaskId,
  assertMigrationId,
  assertScheduleWindow,
  assertTaskId,
  type MigrationCatalogEntry,
  type TaskCatalogEntry,
} from '../lib/catalog';
import { nextMigrationStep, planMigrationMove, type MigrationApplyStatus } from '../migrate/migration-plan';
import {
  buildEnqueueOptions,
  tasksQueueResourceName,
  type TaskQueueTarget,
} from './task-queue';

export const TASK_EXECUTIONS_COLLECTION = 'bksk_task';
export const MIGRATIONS_COLLECTION = 'bksk_migrations';
const ACTIVE_MIGRATION_PLAN = '_active-plan';
const MIGRATION_INACTIVITY_MS = 60 * 60_000;

/** 一時失敗は初回を含めてこの回数まで。結果を確認できない上限到達は unknown。 */
export const MAX_EXECUTION_ATTEMPTS = 3;

/** ハートビートが途切れた試行を、次の配送が引き継げるまでの猶予。 */
export const ATTEMPT_LEASE_MS = 60_000;

export type ExecutionSource = 'manual' | 'schedule' | 'app';

export type ExecutionStatus =
  | 'pending'
  | 'accepted'
  | 'running'
  | 'retrying'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export const EXECUTION_STATUS_LABELS: Record<ExecutionStatus, string> = {
  pending: '投入待ち',
  accepted: '受付済み',
  running: '実行中',
  retrying: '再試行待ち',
  succeeded: '完了',
  failed: '失敗',
  cancelled: '取消',
  unknown: '結果不明（要確認）',
};

type TaskPayload = { kind: 'task'; taskType: string; data: unknown };
type MigrationPayload = {
  kind: 'migration';
  migrationId: string;
  direction?: 'up' | 'down';
  /** 範囲移動の到達点。down の空文字は未適用まで。無いときはこの1件だけ。 */
  targetId?: string;
  /** 範囲の先頭実行 ID。後続の実行 ID はこれに版 ID を足す。 */
  planId?: string;
};
type ExecutionPayload = TaskPayload | MigrationPayload;

export type ExecutionEnvelope = ExecutionPayload & { executionId: string };

export interface ExecutionRequest {
  executionId: string;
  payload: ExecutionPayload;
  source: ExecutionSource;
  actorUid?: string;
  /** 省略は即時実行。 */
  scheduleTime?: Date;
}

interface StoredRequest {
  executionId: string;
  payload: ExecutionPayload;
  source: ExecutionSource;
  actorUid?: string;
  scheduleTime: string | null;
}

interface ExecutionRecord {
  request: StoredRequest;
  target: string;
  status: ExecutionStatus;
  attempts: number;
  attemptId?: string;
  leaseUntil?: number;
  message?: string;
  error?: string;
  /** 最初の実行に保存する。再送時に現在の適用状態から計画を作り直さない。 */
  migrationSteps?: string[];
  migrationPlanStopped?: boolean;
  updatedAt?: unknown;
}

interface MigrationLock {
  ownerId: string;
  executionId: string;
  steps?: string[];
  recovery?: MigrationRecovery;
}

interface MigrationRecovery {
  migrationId: string;
  direction: 'up' | 'down';
  requiresOutcome: boolean;
}

export interface MigrationPlanStatus {
  ownerId: string;
  executionId: string;
  recovery: MigrationRecovery | null;
}

interface MigrationRecord {
  status: 'running' | 'succeeded';
  executionId: string;
  direction?: 'up' | 'down';
  /** ロールバック中も、適用した実行を戻せるように残す。 */
  appliedExecutionId?: string;
  executedAt?: unknown;
}

export interface ExecutionClaim {
  attemptId: string;
  attempts: number;
  request: StoredRequest;
}

export interface ExecutionSummary {
  id: string;
  kind: 'task' | 'migration';
  subjectId: string;
  status: ExecutionStatus;
  source: ExecutionSource;
  actorUid: string;
  scheduleTime: string;
  startedAt: string;
  endedAt: string;
  attempts: number;
  error: string;
  message: string;
  /** マイグレーションだけ。up は適用、down はロールバック。 */
  direction: '' | 'up' | 'down';
}

export class ExecutionConflictError extends Error {
  readonly reason: 'request' | 'started' | 'locked' | 'recovery';

  constructor(message: string, reason: ExecutionConflictError['reason'] = 'request') {
    super(message);
    this.name = 'ExecutionConflictError';
    this.reason = reason;
  }
}

/** 指定した実行 ID に対応する Firestore の台帳文書を参照する。 */
export function executionRef(db: Firestore, executionId: string) {
  assertCloudTaskId(executionId);
  return db.collection(TASK_EXECUTIONS_COLLECTION).doc(executionId);
}

/** ロールバックの指定を判定し、省略時は適用として扱う。 */
function migrationDirection(payload: ExecutionPayload): 'up' | 'down' {
  return payload.kind === 'migration' && payload.direction === 'down' ? 'down' : 'up';
}

/** 指定した版の適用状態を格納する Firestore 文書を参照する。 */
function migrationRef(db: Firestore, migrationId: string) {
  assertMigrationId(migrationId);
  return db.collection(MIGRATIONS_COLLECTION).doc(migrationId);
}

/** 版の ID と区別できる固定の文書で、適用とロールバックの受付を直列化する。 */
function migrationLockRef(db: Firestore) {
  return db.collection(MIGRATIONS_COLLECTION).doc(ACTIVE_MIGRATION_PLAN);
}

/** 管理画面に、現在の計画と復旧に必要な情報を返す。 */
export async function getMigrationPlanStatus(): Promise<MigrationPlanStatus | null> {
  const db = getFirestore();
  const lock = (await migrationLockRef(db).get()).data() as MigrationLock | undefined;
  return lock ? { ownerId: lock.ownerId, executionId: lock.executionId, recovery: lock.recovery ?? null } : null;
}

/** 配信の再試行とは独立して、進まなくなった計画を復旧待ちにする。 */
export async function detectStalledMigrationPlan(): Promise<MigrationPlanStatus | null> {
  const db = getFirestore();
  const ref = migrationLockRef(db);
  return db.runTransaction(async (tx) => {
    const lock = (await tx.get(ref)).data() as MigrationLock | undefined;
    if (!lock || lock.recovery) return null;

    const current = executionRef(db, lock.executionId);
    const snapshot = await tx.get(current);
    const record = snapshot.data() as ExecutionRecord | undefined;
    const payload = record?.request.payload;
    if (!record || payload?.kind !== 'migration') {
      throw new Error(`Active migration execution is missing: ${lock.executionId}`);
    }

    // リース失効だけでは、ワーカーが終了したか分からない。最後の更新からも猶予を取る。
    const lastUpdate = Date.parse(isoTime(record.updatedAt) || isoTime(snapshot.updateTime));
    const lastActivity = Math.max(lastUpdate, record.leaseUntil ?? 0);
    if (!Number.isFinite(lastActivity) || lastActivity + MIGRATION_INACTIVITY_MS > Date.now()) return null;

    const unstarted = record.status === 'pending' || record.status === 'accepted';
    const requiresOutcome = record.status === 'running' || record.status === 'retrying' || record.status === 'unknown';
    const recovery = {
      migrationId: payload.migrationId,
      direction: migrationDirection(payload),
      requiresOutcome,
    };
    const root = executionRef(db, lock.ownerId);
    const rootExists = root.id === current.id || (await tx.get(root)).exists;
    if (rootExists && root.id !== current.id) tx.update(root, { migrationPlanStopped: true });
    tx.update(ref, { recovery });
    tx.update(current, {
      migrationPlanStopped: true,
      ...(unstarted || requiresOutcome ? {
        status: unstarted ? 'cancelled' : 'unknown',
        error: unstarted ? '実行が開始されないまま計画を停止しました。' : '計画が停止しました。実データで適用状態を確認してください。',
        endedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        leaseUntil: FieldValue.delete(),
      } : {}),
    });
    return { ownerId: lock.ownerId, executionId: lock.executionId, recovery };
  });
}

/** 管理者が確認した状態を反映し、停止した計画を閉じてロックを解除する。 */
export async function resolveStalledMigrationPlan(input: {
  executionId: string;
  applied?: boolean;
  actorUid: string;
}): Promise<void> {
  const db = getFirestore();
  const ref = migrationLockRef(db);
  const current = executionRef(db, input.executionId);
  await db.runTransaction(async (tx) => {
    const lock = (await tx.get(ref)).data() as MigrationLock | undefined;
    const recovery = lock?.recovery;
    if (!recovery || lock.executionId !== current.id) {
      throw new ExecutionConflictError('復旧対象が変わりました。画面を再読み込みしてください。', 'recovery');
    }
    if (recovery.requiresOutcome && typeof input.applied !== 'boolean') {
      throw new TypeError('確認した適用状態を指定してください。');
    }

    if (recovery.requiresOutcome) {
      const migration = migrationRef(db, recovery.migrationId);
      const state = (await tx.get(migration)).data() as MigrationRecord | undefined;
      if (state?.status === 'running' && state.executionId !== current.id) {
        throw new ExecutionConflictError('適用状態が変わりました。画面を再読み込みしてください。', 'recovery');
      }
      if (!input.applied) tx.delete(migration);
      else if (state?.status !== 'succeeded') {
        tx.set(migration, {
          ...appliedMigration(state ?? { status: 'running', executionId: current.id }),
          executedAt: state?.executedAt ?? FieldValue.serverTimestamp(),
        });
      }
    }

    tx.update(current, {
      ...(recovery.requiresOutcome
        ? { status: input.applied === (recovery.direction === 'up') ? 'succeeded' : 'failed', error: FieldValue.delete() }
        : {}),
      message: recovery.requiresOutcome
        ? `管理者が${input.applied ? '適用済み' : '未適用'}を確認し、計画を終了しました。`
        : '管理者が停止した計画を終了しました。',
      migrationResolution: {
        actorUid: input.actorUid,
        resolvedAt: FieldValue.serverTimestamp(),
        ...(recovery.requiresOutcome ? { applied: input.applied } : {}),
      },
    });
    tx.delete(ref);
  });
}

/** 現在の実行が所有者の場合だけ、次の計画を受け付けられる状態に戻す。 */
function releaseMigrationLock(
  tx: Transaction,
  ref: DocumentReference,
  lock: MigrationLock | undefined,
  executionId: string,
) {
  if (lock?.executionId === executionId) tx.delete(ref);
}

/** トランザクション内で、台帳文書を投入待ちとして作成する。 */
function createPendingExecution(
  tx: Transaction,
  ref: DocumentReference,
  request: StoredRequest,
  target: string,
  migrationSteps?: string[],
) {
  tx.create(ref, {
    request,
    target,
    status: 'pending',
    attempts: 0,
    ...(migrationSteps ? { migrationSteps } : {}),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/** 例外に指定のエラーコードが付いているか判定する。 */
function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

/** 実行データを検証して台帳とキューで共通に使う形式に整える。 */
function normalizePayload(payload: ExecutionPayload): ExecutionPayload {
  if (payload.kind === 'migration') {
    assertMigrationId(payload.migrationId);
    const normalized: MigrationPayload = {
      kind: 'migration',
      migrationId: payload.migrationId,
      direction: payload.direction === 'down' ? 'down' : 'up',
    };
    if (typeof payload.targetId === 'string') {
      if (payload.targetId !== '') {
        assertMigrationId(payload.targetId);
      }
      normalized.targetId = payload.targetId;
    }
    if (typeof payload.planId === 'string' && payload.planId !== '') {
      assertCloudTaskId(payload.planId);
      normalized.planId = payload.planId;
    }
    return normalized;
  }
  if (payload.kind === 'task') {
    assertTaskId(payload.taskType);
    let round: TaskPayload;
    try {
      round = JSON.parse(JSON.stringify({
        kind: 'task',
        taskType: payload.taskType,
        data: payload.data,
      })) as TaskPayload;
    } catch {
      throw new TypeError('Task data must be JSON serializable');
    }
    if (!round || round.kind !== 'task' || !('data' in round)) {
      throw new TypeError('Task data must be JSON serializable');
    }
    return round;
  }
  throw new TypeError('Execution payload kind must be task or migration');
}

/** 実行依頼を比較・保存できる台帳の形式に変換する。 */
function storedRequest(input: ExecutionRequest, payload: ExecutionPayload): StoredRequest {
  if (input.source !== 'manual' && input.source !== 'schedule' && input.source !== 'app') {
    throw new TypeError('Execution source must be manual, schedule, or app');
  }
  return {
    executionId: input.executionId,
    payload,
    source: input.source,
    ...(input.actorUid ? { actorUid: input.actorUid } : {}),
    scheduleTime: input.scheduleTime?.toISOString() ?? null,
  };
}

/**
 * 台帳へ要求を書いてからキューへ積む。
 * 同じ実行 ID かつ同じ要求は既存の実行を返す。内容が違えば競合。
 * ワーカーが先に進めていても、投入側は状態を巻き戻さない。
 */
export async function enqueueExecution(input: ExecutionRequest, target: TaskQueueTarget = {}) {
  const db = getFirestore();
  const ref = executionRef(db, input.executionId);
  const queueName = tasksQueueResourceName(target.functionName, target.region);
  const payload = normalizePayload(input.payload);
  assertScheduleWindow(input.scheduleTime);
  const request = storedRequest(input, payload);

  // キュー登録より先に実行 ID を依頼に紐づけ、同じ ID の再送で依頼内容が変わることを防ぐ。
  const status = await db.runTransaction(async (tx) => {
    const existing = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (existing) {
      if (!isDeepStrictEqual(existing.request, request) || existing.target !== queueName) {
        throw new ExecutionConflictError('Execution ID is already bound to another request');
      }
      return existing.status;
    }
    createPendingExecution(tx, ref, request, queueName);
    return 'pending' as const;
  });
  return dispatchExecution(db, ref, request, queueName, status);
}

/** 予約された実行をキューに送り、競合があれば台帳の最新状態を返す。 */
async function dispatchExecution(
  db: Firestore,
  ref: DocumentReference,
  request: StoredRequest,
  queueName: string,
  status: ExecutionStatus,
) {
  const { executionId, payload, scheduleTime } = request;
  if (status !== 'pending') {
    return { executionId, status };
  }

  const queue = getFunctions().taskQueue<ExecutionEnvelope>(queueName);
  try {
    await queue.enqueue(
      { ...payload, executionId },
      buildEnqueueOptions(scheduleTime === null ? undefined : new Date(scheduleTime), executionId),
    );
  } catch (error) {
    if (!hasCode(error, 'functions/task-already-exists')) {
      throw error;
    }
  }

  // 登録中に実行や取り消しが先に確定した場合は、台帳の状態を優先する。
  const acceptedStatus = await db.runTransaction(async (tx) => {
    const record = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (!record || record.status !== 'pending') {
      return record?.status ?? 'pending';
    }
    tx.update(ref, { status: 'accepted', updatedAt: FieldValue.serverTimestamp() });
    return 'accepted' as const;
  });
  if (acceptedStatus === 'cancelled') {
    await deleteQueueTask(queueName, executionId);
  }
  return { executionId, status: acceptedStatus };
}

/** 適用順の確認、計画の予約、先頭の台帳作成を同じトランザクションで行う。 */
export async function enqueueMigrationPlan(input: {
  catalog: readonly MigrationCatalogEntry[];
  executionId: string;
  targetId: string;
  direction?: 'up' | 'down';
  actorUid?: string;
}) {
  const { catalog, executionId, targetId, actorUid } = input;
  const direction = input.direction === 'down' ? 'down' : 'up';
  const db = getFirestore();
  const ref = executionRef(db, executionId);
  const lockRef = migrationLockRef(db);
  const queueName = tasksQueueResourceName();
  const admission = await db.runTransaction(async (tx) => {
    const existing = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    const existingPayload = existing?.request.payload;
    const existingSteps = existing?.migrationSteps ?? (
      existingPayload?.kind === 'migration' ? remainingMigrationSteps(catalog.map(entry => entry.id), existingPayload) : []
    );
    if (existing && (
      existingPayload?.kind !== 'migration'
      || existingPayload.planId !== executionId
      || existingPayload.targetId !== targetId
      || migrationDirection(existingPayload) !== direction
      || existing.request.source !== 'manual'
      || existing.request.actorUid !== (actorUid || undefined)
      || existing.target !== queueName
    )) {
      throw new ExecutionConflictError('Execution ID is already bound to another request');
    }
    if (existing && existing.status !== 'pending') {
      return { request: existing.request, steps: existingSteps, status: existing.status };
    }

    const lock = (await tx.get(lockRef)).data() as MigrationLock | undefined;
    if (lock?.recovery) throw new ExecutionConflictError('停止したマイグレーション計画の復旧が必要です。', 'recovery');
    if (lock && (lock.ownerId !== executionId || lock.executionId !== executionId)) {
      throw new ExecutionConflictError('別のマイグレーション計画が実行中です。', 'locked');
    }
    if (existing && lock) {
      return { request: existing.request, steps: existingSteps, status: existing.status };
    }

    const states = await readMigrationStateMap(tx, db, catalog.map(entry => entry.id));
    const { steps } = planMigrationMove({ catalog, states, direction, targetId });
    const first = steps[0];
    if (!first) throw new TypeError('移動するマイグレーションがありません。');
    for (const step of steps.slice(1)) assertCloudTaskId(`${executionId}_${step}`);
    const payload = normalizePayload({ kind: 'migration', migrationId: first, direction, targetId, planId: executionId });
    const request = storedRequest({ executionId, source: 'manual', actorUid, payload }, payload);
    if (existing && !isDeepStrictEqual(existing.request, request)) {
      throw new ExecutionConflictError('適用状態が変わったため、以前の計画を再投入できません。');
    }
    if (!existing) createPendingExecution(tx, ref, request, queueName, steps);
    tx.set(lockRef, { ownerId: executionId, executionId, steps });
    return { request, steps, status: 'pending' as const };
  });
  const result = await dispatchExecution(db, ref, admission.request, queueName, admission.status);
  return { ...result, steps: admission.steps };
}

/** 計画の先頭から到達点までの順序を、公開前に保存された実行から復元する。 */
function remainingMigrationSteps(catalogIds: readonly string[], payload: MigrationPayload): string[] {
  const first = catalogIds.indexOf(payload.migrationId);
  if (first === -1 || payload.targetId === undefined) return [];
  if (migrationDirection(payload) === 'down') {
    const target = payload.targetId === '' ? -1 : catalogIds.indexOf(payload.targetId);
    if (target === -1 && payload.targetId !== '') return [];
    return catalogIds.slice(target + 1, first + 1).reverse();
  }
  return catalogIds.slice(first, catalogIds.indexOf(payload.targetId) + 1);
}

/** 計画のロックと同じトランザクションで、カタログに対応する適用状態を読み取る。 */
async function readMigrationStateMap(
  tx: Transaction,
  db: Firestore,
  ids: readonly string[],
): Promise<Map<string, MigrationApplyStatus>> {
  if (ids.length === 0) return new Map();
  const snapshots = await tx.getAll(...ids.map(id => migrationRef(db, id)));
  return new Map(snapshots.map(snap => {
    const status = snap.data()?.status;
    return [snap.id, status === 'running' || status === 'succeeded' ? status : 'absent'];
  }));
}

/** 成功した版の次を予約し、最終版なら計画のロックを解除する。 */
export async function continueMigrationPlan(
  executionId: string,
  catalogIds: readonly string[],
): Promise<void> {
  const db = getFirestore();
  const lockRef = migrationLockRef(db);
  const continuation = await db.runTransaction(async (tx) => {
    const record = (await tx.get(executionRef(db, executionId))).data() as ExecutionRecord | undefined;
    const payload = record?.request.payload;
    if (record?.status !== 'succeeded' || record.migrationPlanStopped || payload?.kind !== 'migration' || typeof payload.targetId !== 'string' || !payload.planId) {
      return null;
    }

    const lock = (await tx.get(lockRef)).data() as MigrationLock | undefined;
    if (lock?.recovery) return null;
    const root = payload.planId === executionId
      ? record
      : (await tx.get(executionRef(db, payload.planId))).data() as ExecutionRecord | undefined;
    if (root?.migrationPlanStopped) return null;
    const steps = record.migrationSteps ?? (lock?.ownerId === payload.planId ? lock.steps : undefined) ?? root?.migrationSteps;
    const currentIndex = steps?.indexOf(payload.migrationId) ?? -1;
    const nextId = steps
      ? (currentIndex >= 0 ? steps[currentIndex + 1] : undefined)
      : nextMigrationStep(catalogIds, payload.migrationId, migrationDirection(payload), payload.targetId);
    if (!nextId) {
      releaseMigrationLock(tx, lockRef, lock, executionId);
      return null;
    }

    const nextExecutionId = `${payload.planId}_${nextId}`;
    const ref = executionRef(db, nextExecutionId);
    const request: StoredRequest = {
      ...record.request,
      executionId: nextExecutionId,
      payload: { ...payload, migrationId: nextId },
      scheduleTime: null,
    };
    const existing = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (existing && (!isDeepStrictEqual(existing.request, request) || existing.target !== record.target)) {
      releaseMigrationLock(tx, lockRef, lock, executionId);
      return { conflict: nextExecutionId } as const;
    }
    if (existing && existing.status !== 'pending') return null;
    if (lock && (lock.ownerId !== payload.planId || (lock.executionId !== executionId && lock.executionId !== nextExecutionId))) {
      throw new ExecutionConflictError('別のマイグレーション計画が実行中です。', 'locked');
    }

    if (!existing) createPendingExecution(tx, ref, request, record.target);
    tx.set(lockRef, { ...lock, ownerId: payload.planId, executionId: nextExecutionId });
    return { ref, request, target: record.target };
  });
  if (!continuation) return;
  if ('conflict' in continuation) {
    console.warn('Migration plan could not enqueue the next version', continuation.conflict);
    return;
  }
  await dispatchExecution(db, continuation.ref, continuation.request, continuation.target, 'pending');
}

/**
 * 最初の開始が確定する前だけ取り消す。
 * 開始と取消は同じ文書のトランザクションで先に確定した側を採用する。
 */
export async function cancelExecution(
  executionId: string,
  { allowMigration = true }: { allowMigration?: boolean } = {},
): Promise<boolean> {
  const db = getFirestore();
  const ref = executionRef(db, executionId);
  const target = await db.runTransaction(async (tx) => {
    const record = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (!record || (!allowMigration && record.request.payload.kind === 'migration')) {
      return null;
    }
    if (record.status === 'cancelled') {
      return record.target;
    }
    if (record.attempts !== 0 || (record.status !== 'pending' && record.status !== 'accepted')) {
      throw new ExecutionConflictError(
        'Execution cannot be cancelled after it has started',
        'started',
      );
    }
    const lockRef = migrationLockRef(db);
    const lock = record.request.payload.kind === 'migration'
      ? (await tx.get(lockRef)).data() as MigrationLock | undefined
      : undefined;
    tx.update(ref, {
      status: 'cancelled',
      endedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    releaseMigrationLock(tx, lockRef, lock, executionId);
    return record.target;
  });
  if (!target) {
    return false;
  }
  await deleteQueueTask(target, executionId);
  return true;
}

/** 取り消した実行のタスクをキューから削除し、削除時のエラーを扱う。 */
async function deleteQueueTask(target: string, executionId: string) {
  try {
    await getFunctions().taskQueue(target).delete(executionId);
  } catch (error) {
    if (!hasCode(error, 'functions/not-found') && !hasCode(error, 'not-found')) {
      console.warn('Cancelled execution delivery could not be deleted', executionId, error);
    }
  }
}

/**
 * 試行 ID と有効期限を記録してから処理する。
 * 有効な試行がある間は、その試行が実行を持つ。期限切れで試行枠が残っていれば同じ ID で取り直す。
 * マイグレーションは成功済みをスキップする。別の実行が持っている間は、先の実行に任せる。
 */
export async function claimExecution(executionId: string, catalogIds: readonly string[] = []): Promise<ExecutionClaim | null> {
  const db = getFirestore();
  const ref = executionRef(db, executionId);
  const attemptId = randomUUID();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const record = snap.data() as ExecutionRecord | undefined;
    if (!record) {
      throw new Error('Execution ledger entry is missing');
    }
    const payload = record.request.payload;
    const migrationId = payload.kind === 'migration' ? payload.migrationId : '';
    const migration = migrationId ? migrationRef(db, migrationId) : null;
    const migrationSnap = migration ? await tx.get(migration) : null;
    const migrationRecord = migrationSnap?.data() as MigrationRecord | undefined;

    if (
      record.status === 'cancelled'
      || record.status === 'succeeded'
      || record.status === 'failed'
      || record.status === 'unknown'
    ) {
      return null;
    }
    const now = Date.now();
    if (record.status === 'running' && (record.leaseUntil ?? 0) > now) {
      throw new ExecutionConflictError('Execution attempt is already in progress', 'locked');
    }
    const lockRef = migrationLockRef(db);
    const lock = migration ? (await tx.get(lockRef)).data() as MigrationLock | undefined : undefined;
    if (lock?.recovery) throw new ExecutionConflictError('停止したマイグレーション計画の復旧が必要です。', 'recovery');
    const ownerId = payload.kind === 'migration' ? payload.planId ?? executionId : executionId;
    if (lock && (lock.ownerId !== ownerId || lock.executionId !== executionId)) {
      throw new ExecutionConflictError('別のマイグレーション計画が実行中です。', 'locked');
    }
    const direction = migrationDirection(payload);
    if (direction === 'down') {
      const ownsRollback = migrationRecord?.status === 'running'
        && migrationRecord.executionId === executionId
        && migrationRecord.direction === 'down';
      if (!ownsRollback && migrationRecord?.status !== 'succeeded') {
        tx.update(ref, {
          status: 'failed',
          error: '適用されていないためロールバックできません',
          endedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          leaseUntil: FieldValue.delete(),
        });
        releaseMigrationLock(tx, lockRef, lock, executionId);
        return null;
      }
    } else if (migrationRecord?.status === 'succeeded') {
      if (!lock && payload.kind === 'migration' && payload.planId && payload.targetId !== undefined) {
        tx.set(lockRef, { ownerId, executionId });
      }
      tx.update(ref, {
        status: 'succeeded',
        message: '実行済みのためスキップしました',
        endedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return null;
    }
    if (
      migrationRecord?.status === 'running'
      && migrationRecord.executionId !== executionId
    ) {
      throw new ExecutionConflictError('Migration is already running', 'locked');
    }
    // 処理結果を確定できないまま試行枠を使い切った場合は、結果不明として記録する。
    if (record.attempts >= MAX_EXECUTION_ATTEMPTS) {
      tx.update(ref, {
        status: 'unknown',
        error: '試行上限に達しましたが、結果を確認できません',
        endedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        leaseUntil: FieldValue.delete(),
      });
      // マイグレーションの結果を確認できるまで、実行中の印とロックを残す。
      if (migration && !lock) tx.set(lockRef, { ownerId, executionId });
      return null;
    }

    const position = migration ? catalogIds.indexOf(migrationId) : -1;
    if (position >= 0 && !lock?.steps) {
      // 旧版ですでにキューに載った実行は、現在の適用順を起動時にも確認する。
      const states = await readMigrationStateMap(tx, db, catalogIds.filter(id => id !== migrationId));
      if ([...states.values()].includes('running')) {
        throw new ExecutionConflictError('別のマイグレーションが実行中です。', 'locked');
      }
      const ordered = direction === 'up'
        ? catalogIds.slice(0, position).every(id => states.get(id) === 'succeeded')
        : catalogIds.slice(position + 1).every(id => states.get(id) === 'absent');
      if (!ordered) {
        tx.update(ref, {
          status: 'failed',
          error: '適用順が変わったため、マイグレーションを実行できません。',
          endedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          leaseUntil: FieldValue.delete(),
        });
        if (migration && migrationRecord?.executionId === executionId && migrationRecord.status === 'running') {
          restoreOrClearMigration(tx, migration, payload, migrationRecord);
        }
        releaseMigrationLock(tx, lockRef, lock, executionId);
        return null;
      }
    }

    const attempts = record.attempts + 1;
    tx.update(ref, {
      status: 'running',
      attempts,
      attemptId,
      leaseUntil: now + ATTEMPT_LEASE_MS,
      ...(attempts === 1 ? { startedAt: FieldValue.serverTimestamp() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (migration) {
      if (!lock) tx.set(lockRef, { ownerId, executionId });
      tx.set(migration, runningMigration(executionId, direction, migrationRecord));
    }
    return { attemptId, attempts, request: record.request };
  });
}

/** 台帳上で実行中の試行 ID が一致する場合に有効期限を延長する。 */
export async function extendAttemptLease(executionId: string, attemptId: string): Promise<void> {
  const db = getFirestore();
  const ref = executionRef(db, executionId);
  await db.runTransaction(async (tx) => {
    const record = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (record?.status !== 'running' || record.attemptId !== attemptId) {
      return;
    }
    tx.update(ref, {
      leaseUntil: Date.now() + ATTEMPT_LEASE_MS,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * 台帳の現在の試行 ID と一致するときだけ結果を確定する。
 * 適用成功は `bksk_migrations` に記録し、ロールバック成功時は適用記録を削除する。
 */
export async function finishExecution(
  executionId: string,
  attemptId: string,
  status: 'succeeded' | 'retrying' | 'failed',
  detail: string,
): Promise<boolean> {
  const db = getFirestore();
  const ref = executionRef(db, executionId);
  return db.runTransaction(async (tx) => {
    const record = (await tx.get(ref)).data() as ExecutionRecord | undefined;
    if (record?.status !== 'running' || record.attemptId !== attemptId) {
      return false;
    }
    const payload = record.request.payload;
    const migrationId = payload.kind === 'migration' ? payload.migrationId : '';
    const migration = migrationId ? migrationRef(db, migrationId) : null;
    let current: MigrationRecord | undefined;
    if (migration) {
      current = (await tx.get(migration)).data() as MigrationRecord | undefined;
      if (current && current.executionId !== executionId) {
        return false;
      }
    }
    const lockRef = migrationLockRef(db);
    const lock = migration ? (await tx.get(lockRef)).data() as MigrationLock | undefined : undefined;
    tx.update(ref, {
      status,
      leaseUntil: FieldValue.delete(),
      ...(status === 'succeeded' ? { message: detail, error: FieldValue.delete() } : { error: detail }),
      ...(status === 'retrying' ? {} : { endedAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (!migration) {
      return true;
    }
    const hasContinuation = payload.kind === 'migration' && payload.planId && payload.targetId !== undefined;
    if (status === 'failed' || (status === 'succeeded' && !hasContinuation)) {
      releaseMigrationLock(tx, lockRef, lock, executionId);
    }
    // ロールバック成功時は適用済みの記録を削除し、失敗が確定した場合は以前の適用状態に戻す。
    if (status === 'succeeded' && migrationDirection(record.request.payload) === 'down') {
      tx.delete(migration);
    } else if (status === 'succeeded') {
      tx.set(migration, {
        status: 'succeeded',
        executionId,
        direction: 'up',
        executedAt: FieldValue.serverTimestamp(),
      });
    } else if (status === 'failed' && migrationDirection(record.request.payload) === 'down' && current) {
      tx.set(migration, appliedMigration(current));
    } else if (status === 'failed') {
      tx.delete(migration);
    }
    return true;
  });
}

/** 条件に一致する実行履歴を新しい順に取得する。 */
export async function listExecutions(
  limit = 50,
  kind?: 'task' | 'migration',
  subjectId?: string,
): Promise<ExecutionSummary[]> {
  const size = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50;
  const found: ExecutionSummary[] = [];
  await eachExecutionPage((summary) => {
    if (kind && summary.kind !== kind) {
      return true;
    }
    if (subjectId && summary.subjectId !== subjectId) {
      return true;
    }
    found.push(summary);
    return found.length < size;
  });
  return found;
}

/** 指定したタスクまたはマイグレーションごとに、作成時刻が最新の実行を返す。 */
export async function latestExecutions(
  kind: 'task' | 'migration',
  subjectIds: readonly string[],
): Promise<ExecutionSummary[]> {
  const wanted = new Set(subjectIds);
  const found = new Map<string, ExecutionSummary>();
  if (wanted.size === 0) {
    return [];
  }
  await eachExecutionPage((summary) => {
    if (summary.kind === kind && wanted.has(summary.subjectId) && !found.has(summary.subjectId)) {
      found.set(summary.subjectId, summary);
    }
    return found.size < wanted.size;
  });
  return [...found.values()];
}

/** 実行台帳を新しい順にページ単位で読み、指定された条件で読み取りを打ち切る。 */
async function eachExecutionPage(visit: (summary: ExecutionSummary) => boolean): Promise<void> {
  const query = getFirestore()
    .collection(TASK_EXECUTIONS_COLLECTION)
    .orderBy('createdAt', 'desc');
  let last: QueryDocumentSnapshot | undefined;
  for (let page = 0; page < 8; page += 1) {
    const snap = await (last ? query.startAfter(last) : query).limit(50).get();
    if (snap.empty) {
      return;
    }
    last = snap.docs[snap.docs.length - 1];
    for (const doc of snap.docs) {
      if (!visit(summarizeExecution(doc))) {
        return;
      }
    }
    if (snap.size < 50) {
      return;
    }
  }
}

/** 実行中のマイグレーションの記録を作り、必要な場合は以前の適用情報を残す。 */
function runningMigration(
  executionId: string,
  direction: 'up' | 'down',
  current: MigrationRecord | undefined,
) {
  const appliedExecutionId = direction === 'down'
    ? current?.status === 'succeeded'
      ? current.executionId
      : current?.appliedExecutionId
    : undefined;
  return {
    status: 'running' as const,
    executionId,
    direction,
    ...(appliedExecutionId ? { appliedExecutionId } : {}),
    ...(direction === 'down' && current?.executedAt ? { executedAt: current.executedAt } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** 実行中の記録から復元に使う適用済みの情報を組み立てる。 */
function appliedMigration(current: MigrationRecord | undefined) {
  return {
    status: 'succeeded' as const,
    executionId: current?.appliedExecutionId || current?.executionId || '',
    direction: 'up' as const,
    ...(current?.executedAt ? { executedAt: current.executedAt } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

/** 失敗したロールバックの適用状態を復元するか、実行中の記録を削除する。 */
function restoreOrClearMigration(
  tx: Transaction,
  migration: DocumentReference,
  payload: ExecutionPayload,
  current: MigrationRecord,
) {
  if (migrationDirection(payload) === 'down' && current.appliedExecutionId) {
    tx.set(migration, appliedMigration(current));
    return;
  }
  tx.delete(migration);
}

/** 台帳文書を管理画面向けの実行情報に変換する。 */
function summarizeExecution(doc: { id: string; data: () => unknown }): ExecutionSummary {
  const data = doc.data() as ExecutionRecord & { startedAt?: unknown; endedAt?: unknown };
  const payload = data.request?.payload;
  const kind = payload?.kind === 'migration' ? 'migration' : 'task';
  const subjectId = kind === 'migration'
    ? payload && 'migrationId' in payload ? payload.migrationId : ''
    : payload && 'taskType' in payload ? payload.taskType : '';
  return {
    id: doc.id,
    kind,
    subjectId,
    status: data.status,
    source: data.request?.source,
    actorUid: data.request?.actorUid ?? '',
    scheduleTime: data.request?.scheduleTime ?? '',
    startedAt: isoTime(data.startedAt),
    endedAt: isoTime(data.endedAt),
    attempts: data.attempts ?? 0,
    error: typeof data.error === 'string' ? data.error : '',
    message: typeof data.message === 'string' ? data.message : '',
    direction: payload?.kind === 'migration' ? migrationDirection(payload) : '',
  };
}

/** 指定した版の適用状態を台帳から取得する。 */
export async function listMigrationStates(ids: readonly string[]): Promise<Array<{
  id: string;
  status: 'running' | 'succeeded' | 'absent';
}>> {
  if (ids.length === 0) {
    return [];
  }
  const db = getFirestore();
  const refs = ids.map((id) => {
    assertMigrationId(id);
    return db.collection(MIGRATIONS_COLLECTION).doc(id);
  });
  const snaps = await db.getAll(...refs);
  return snaps.map((snap) => {
    const status = snap.data()?.status;
    return {
      id: snap.id,
      status: status === 'running' || status === 'succeeded' ? status : 'absent',
    };
  });
}

/** 実行種別とタスクまたはマイグレーションの ID から対象を表すキーを作る。 */
export function subjectName(
  summary: Pick<ExecutionSummary, 'kind' | 'subjectId'>,
  tasks: readonly Pick<TaskCatalogEntry, 'id' | 'name'>[],
  migrations: readonly Pick<MigrationCatalogEntry, 'id' | 'name'>[],
): string {
  const list = summary.kind === 'migration' ? migrations : tasks;
  return list.find((item) => item.id === summary.subjectId)?.name ?? summary.subjectId;
}

/** 文字列や Firestore のタイムスタンプを扱い、表示用の日時文字列を返す。 */
function isoTime(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const toDate = (value as { toDate?: unknown }).toDate;
    if (typeof toDate === 'function') {
      const date = toDate.call(value);
      if (date instanceof Date && !Number.isNaN(date.getTime())) {
        return date.toISOString();
      }
    }
  }
  return '';
}
