import type { InlineScheduleDefinition } from '@enlt-bakusoku/functions';

const daily: InlineScheduleDefinition = {
  id: 'daily',
  schedule: '0 3 * * *',
  timeZone: 'Asia/Tokyo',
  /** 定期実行の予定時刻をログに記録する。 */
  async execute(event) {
    const logger = await import('firebase-functions/logger');
    logger.info('Daily schedule ran', { scheduleTime: event.scheduleTime });
  },
};

export default daily;
