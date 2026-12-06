import type { TaskDefinition, TaskResult } from '@enlt-bakusoku/functions';
import { formatNotice } from '../lib/format-notice';

const noticeKinds = new Set(['meal-reminder', 'digest']);

/** ユーザーごとに実行時刻が違う処理の見本。enqueueTask で実行 ID と時刻を指定して積む。 */
const userNotice: TaskDefinition<{ userId: string; kind: string }> = {
  id: 'user-notice',
  name: 'ユーザー通知',
  description: '指定したユーザーへ、指定時刻に通知する見本',
  fields: [
    { key: 'userId', label: 'ユーザー', type: 'user' },
    {
      key: 'kind',
      label: '種別',
      type: 'select',
      options: [
        { value: 'meal-reminder', label: '食事リマインド' },
        { value: 'digest', label: 'まとめ' },
      ],
    },
  ],
  schema: {
    /** ユーザー ID と通知種別を検証する。 */
    parse(input: unknown) {
      const data = typeof input === 'object' && input !== null ? input as { userId?: unknown; kind?: unknown } : {};
      if (typeof data.userId !== 'string' || data.userId.trim() === '') {
        throw new Error('ユーザーが必要です。');
      }
      if (typeof data.kind !== 'string' || !noticeKinds.has(data.kind)) {
        throw new Error('種別は候補から選んでください。');
      }
      return { userId: data.userId, kind: data.kind };
    },
  },
  /** 通知対象と実行情報をログに記録し、通知文を実行結果として返す。 */
  execute: async (context): Promise<TaskResult> => {
    const logger = await import('firebase-functions/logger');
    logger.info('user-notice', {
      userId: context.data.userId,
      kind: context.data.kind,
      executionId: context.executionId,
      scheduledTime: context.scheduledTime,
      attempt: context.attempt,
    });
    return {
      success: true,
      message: formatNotice(context.data.userId, context.data.kind),
    };
  },
};

export default userNotice;
