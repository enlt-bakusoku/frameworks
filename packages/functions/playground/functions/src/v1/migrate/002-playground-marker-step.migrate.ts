import type { MigrationDefinition } from '@enlt-bakusoku/functions';

const id = '002-playground-marker-step';

const migration: MigrationDefinition = {
  id,
  name: 'playground マーカー 2',
  description: '_playground/marker の step を 2 にする',
  /** 動作確認用のマーカーを手順 2 に更新し、実行 ID を保存する。 */
  async execute(context) {
    await context.db.collection('_playground').doc('marker').set({
      step: 2,
      source: id,
      executionId: context.executionId,
      updatedAt: new Date(),
    }, { merge: true });
    return {
      success: true,
      message: 'Playground marker is at step 2.',
      processedCount: 1,
      updatedCount: 1,
    };
  },
  /** マーカーを手順 1 に戻す。 */
  async rollback(context) {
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
};

export default migration;
