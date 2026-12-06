import { assertCloudTaskId } from '../lib/catalog';

/** `export const tasks` としたときの Cloud Functions 名。 */
export const TASKS_FUNCTION_NAME = 'tasks';

export const TASKS_REGION = 'asia-northeast1';

/** これ以内、または過去の時刻は delay 0 で積む。 */
export const TASK_IMMEDIATE_THRESHOLD_MS = 1_000;

const DEFAULT_DISPATCH_DEADLINE_SECONDS = 600;
const MIN_DISPATCH_DEADLINE_SECONDS = 15;
const MAX_DISPATCH_DEADLINE_SECONDS = 1800;

export interface TaskQueueTarget {
  functionName?: string;
  region?: string;
}

/** リージョンと関数名から Firebase Admin SDK に渡すキューのリソース名を作る。 */
export function tasksQueueResourceName(
  functionName: string = TASKS_FUNCTION_NAME,
  region: string = TASKS_REGION,
): string {
  return `locations/${region}/functions/${functionName}`;
}

/**
 * 実行 ID を組み立てる。区切りは `_`。
 * 同じ操作の再送では同じ ID を使い、別の操作では ID を変える。
 */
export function buildTaskId(parts: readonly string[]): string {
  if (parts.length === 0) {
    throw new Error('Task id parts are required');
  }
  for (const part of parts) {
    if (!/^[A-Za-z0-9-]+$/.test(part)) {
      throw new Error(`Task id part ${part} must be letters, digits, and hyphens`);
    }
  }
  const id = parts.join('_');
  assertCloudTaskId(id);
  return id;
}

/** 実行期限の既定値を補い、Cloud Tasks が許容する整数秒の範囲を検証する。 */
export function resolveDispatchDeadline(seconds?: number): number {
  const value = seconds ?? DEFAULT_DISPATCH_DEADLINE_SECONDS;
  if (
    !Number.isInteger(value)
    || value < MIN_DISPATCH_DEADLINE_SECONDS
    || value > MAX_DISPATCH_DEADLINE_SECONDS
  ) {
    throw new Error(
      `dispatchDeadlineSeconds must be an integer from ${MIN_DISPATCH_DEADLINE_SECONDS} to ${MAX_DISPATCH_DEADLINE_SECONDS}`,
    );
  }
  return value;
}

/** 予約時刻、実行 ID、実行期限をキュー登録用のオプションにまとめる。 */
export function buildEnqueueOptions(
  scheduleTime: Date | undefined,
  id: string,
  dispatchDeadlineSeconds?: number,
): { scheduleTime: Date; dispatchDeadlineSeconds: number; id: string }
  | { scheduleDelaySeconds: 0; dispatchDeadlineSeconds: number; id: string } {
  if (scheduleTime !== undefined && (!(scheduleTime instanceof Date) || Number.isNaN(scheduleTime.getTime()))) {
    throw new Error('scheduleTime must be a valid Date');
  }
  assertCloudTaskId(id);
  const deadline = resolveDispatchDeadline(dispatchDeadlineSeconds);
  const base = { dispatchDeadlineSeconds: deadline, id };
  if (!scheduleTime || scheduleTime.getTime() <= Date.now() + TASK_IMMEDIATE_THRESHOLD_MS) {
    return { scheduleDelaySeconds: 0, ...base };
  }
  return { scheduleTime, ...base };
}
