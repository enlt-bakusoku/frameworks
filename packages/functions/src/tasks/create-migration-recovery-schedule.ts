import { logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { detectStalledMigrationPlan } from './task-execution';
import { TASKS_REGION } from './task-queue';

/** キューの再配信に頼らず、更新が止まったマイグレーション計画を定期検出する。 */
export function createMigrationRecoverySchedule(options: { region?: string } = {}) {
  return onSchedule({ schedule: 'every 5 minutes', region: options.region ?? TASKS_REGION }, async () => {
    const plan = await detectStalledMigrationPlan();
    if (plan) logger.warn('Migration plan requires recovery', { ...plan });
  });
}
