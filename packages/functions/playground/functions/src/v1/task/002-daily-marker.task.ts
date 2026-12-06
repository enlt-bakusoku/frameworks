import type { TaskDefinition, TaskResult } from '@enlt-bakusoku/functions';

/** 管理画面から対象日を指定して実行する見本。 */
const dailyMarker: TaskDefinition<{ date: string }> = {
  id: 'daily-marker',
  name: '日付指定タスクの見本',
  description: '指定した対象日をログに出して成功を返す',
  fields: [
    { key: 'date', label: '対象日', type: 'text', required: false, placeholder: '省略すると空のまま実行します' },
  ],
  schema: {
    /** 対象日が指定されていれば文字列であることを検証する。 */
    parse(input: unknown) {
      const date = typeof input === 'object' && input !== null && 'date' in input
        ? (input as { date?: unknown }).date
        : undefined;
      if (date !== undefined && typeof date !== 'string') {
        throw new Error('対象日の形式が正しくありません。');
      }
      return { date: typeof date === 'string' ? date : '' };
    },
  },
  /** 対象日と実行情報をログに記録する。 */
  execute: async (context): Promise<TaskResult> => {
    const logger = await import('firebase-functions/logger');
    logger.info('daily-marker', {
      date: context.data.date,
      executionId: context.executionId,
      attempt: context.attempt,
    });
    return {
      success: true,
      message: 'Daily marker completed.',
    };
  },
};

export default dailyMarker;
