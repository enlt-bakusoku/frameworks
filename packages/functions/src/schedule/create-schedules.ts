import { createHash } from 'node:crypto';
import { logger } from 'firebase-functions/v2';
import { onSchedule, type ScheduledEvent, type ScheduleFunction, type ScheduleOptions } from 'firebase-functions/v2/scheduler';
import {
  assertScheduleId,
  assertTaskId,
  type TaskCatalogEntry,
} from '../lib/catalog';
import { enqueueTask } from '../tasks/enqueue-task';

export interface ScheduleRegistration {
  /** 周期の中で一意な登録 ID。実行 ID の材料になる。 */
  id: string;
  taskId: string;
  data: (event: ScheduledEvent) => unknown | Promise<unknown>;
}

interface ScheduleConfig {
  id: string;
  schedule: string;
  timeZone: string;
}

export interface ScheduleDefinition extends ScheduleConfig {
  tasks: readonly ScheduleRegistration[];
  execute?: never;
}

export interface InlineScheduleDefinition extends ScheduleConfig {
  execute: (event: ScheduledEvent) => void | Promise<void>;
  tasks?: never;
}

export interface ScheduleBuildOptions {
  region?: string;
  timeoutSeconds?: number;
  memory?: ScheduleOptions['memory'];
  retryCount?: number;
}

const DEFAULT_SCHEDULE_OPTIONS = {
  region: 'asia-northeast1',
  timeoutSeconds: 60,
  memory: '256MiB' as const,
  retryCount: 3,
  minBackoffSeconds: 30,
};

/**
 * 周期 ID をキーにした `onSchedule` を返す。
 * `export const schedule = createSchedules(...)` とすると、関数名は `schedule-<周期 id>` になる。
 * execute がある周期はその場で処理し、タスク登録がある周期は共通のキューへ積む。
 */
export function createSchedules(
  definitions: readonly (ScheduleDefinition | InlineScheduleDefinition)[],
  catalog: readonly TaskCatalogEntry[],
  options: ScheduleBuildOptions = {},
): Record<string, ScheduleFunction> {
  const byTask = new Map(catalog.map((task) => [task.id, task]));
  const schedules: Record<string, ScheduleFunction> = {};
  for (const definition of definitions) {
    assertScheduleId(definition.id);
    if (schedules[definition.id]) {
      throw new Error(`Duplicate schedule id: ${definition.id}`);
    }
    const schedule = definition.schedule.trim();
    const timeZone = definition.timeZone.trim();
    if (!schedule) {
      throw new Error(`Schedule ${definition.id} needs a cron expression`);
    }
    if (!timeZone) {
      throw new Error(`Schedule ${definition.id} needs a time zone`);
    }
    const execute = definition.execute;
    const registrations = definition.tasks ?? [];
    if (typeof execute === 'function' && definition.tasks !== undefined) {
      throw new Error(`Schedule ${definition.id} cannot use both execute and tasks`);
    }
    if (typeof execute !== 'function' && registrations.length === 0) {
      throw new Error(`Schedule ${definition.id} needs a task registration or execute handler`);
    }
    const seen = new Set<string>();
    for (const registration of registrations) {
      assertTaskId(registration.id);
      assertTaskId(registration.taskId);
      if (seen.has(registration.id)) {
        throw new Error(`Duplicate schedule registration: ${registration.id}`);
      }
      seen.add(registration.id);
      if (!byTask.has(registration.taskId)) {
        throw new Error(`Schedule ${definition.id} references unknown task ${registration.taskId}`);
      }
    }

    const scheduleOptions: ScheduleOptions = {
      schedule,
      timeZone,
      region: options.region ?? DEFAULT_SCHEDULE_OPTIONS.region,
      timeoutSeconds: options.timeoutSeconds ?? DEFAULT_SCHEDULE_OPTIONS.timeoutSeconds,
      memory: options.memory ?? DEFAULT_SCHEDULE_OPTIONS.memory,
      retryCount: options.retryCount ?? DEFAULT_SCHEDULE_OPTIONS.retryCount,
      minBackoffSeconds: DEFAULT_SCHEDULE_OPTIONS.minBackoffSeconds,
    };
    schedules[definition.id] = onSchedule(scheduleOptions, typeof execute === 'function'
      ? (event: ScheduledEvent) => execute.call(definition, event)
      : (event: ScheduledEvent) => enqueueScheduleTasks(definition.id, registrations, catalog, event));
  }
  return schedules;
}

/** スケジュール ID、実行時刻、登録 ID から同じ配信で再利用できる実行 ID を作る。 */
export function scheduleExecutionId(scheduleId: string, scheduleTime: string, registrationId: string): string {
  return createHash('sha256')
    .update(JSON.stringify([scheduleId, scheduleTime, registrationId]))
    .digest('hex');
}

/** スケジュールに紐づくタスクを実行キューに登録する。 */
async function enqueueScheduleTasks(
  scheduleId: string,
  registrations: readonly ScheduleRegistration[],
  catalog: readonly TaskCatalogEntry[],
  event: ScheduledEvent,
) {
  const scheduledAt = event.scheduleTime;
  if (!scheduledAt) {
    throw new Error(`Schedule ${scheduleId} is missing scheduleTime`);
  }
  const scheduleTime = new Date(scheduledAt);
  if (Number.isNaN(scheduleTime.getTime())) {
    throw new Error(`Schedule ${scheduleId} has an invalid scheduleTime`);
  }
  const settled = await Promise.allSettled(registrations.map(async (registration) => {
    const data = await registration.data(event);
    await enqueueTask({
      catalog,
      executionId: scheduleExecutionId(scheduleId, scheduledAt, registration.id),
      taskType: registration.taskId,
      data,
      scheduleTime,
      source: 'schedule',
    });
  }));
  const failures = settled.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
  if (failures.length > 0) {
    logger.error('Schedule enqueue failed', { scheduleId, scheduledAt, failures });
    throw failures[0];
  }
}
