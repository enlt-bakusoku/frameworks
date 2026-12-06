import type { MigrationDefinition } from '@enlt-bakusoku/functions';

const id = '001-seed-playground-marker';

const migration: MigrationDefinition = {
  id,
  name: 'playground マーカー 1',
  description: '_playground/marker の step を 1 にする',
  /** 動作確認用のマーカーを手順 1 に更新し、実行 ID を保存する。 */
  async execute(context) {
    await context.db.collection('_playground').doc('marker').set({
      step: 1,
      source: id,
      executionId: context.executionId,
      updatedAt: new Date(),
    }, { merge: true });
    return {
      success: true,
      message: 'Playground marker is at step 1.',
      processedCount: 1,
      updatedCount: 1,
    };
  },
  /** 作成したマーカーを削除する。 */
  async rollback(context) {
    await context.db.collection('_playground').doc('marker').delete();
    return {
      success: true,
      message: 'Playground marker removed.',
      processedCount: 1,
      updatedCount: 1,
    };
  },
};

export default migration;
