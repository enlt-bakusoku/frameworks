import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';
import { createMailDeliveryFunction, createMailDeliveryRecoverySchedule, createMigrationRecoverySchedule, createSchedules, createTasksFunction } from '@enlt-bakusoku/functions';
import { schedules, taskCatalog, tasksBinding } from './v1/catalog.generated';
import { sendMail } from './v1/mail/mails';

// Firebase Functions のグローバルオプションを設定
setGlobalOptions({ region: 'asia-northeast1' });
// タイムゾーンを Asia/Tokyo に設定
process.env.TZ = 'Asia/Tokyo';
// Firebase Admin SDK を初期化
initializeApp();

// タスク関数を作成
export const tasks = createTasksFunction(tasksBinding);
export const migrationsRecovery = createMigrationRecoverySchedule();

// スケジュール関数を作成
export const schedule = createSchedules(schedules, taskCatalog);

// メール配信関数を作成
export const mails = createMailDeliveryFunction(sendMail);
export const mailsRecovery = createMailDeliveryRecoverySchedule();

// ドキュメントトリガー系のサンプル関数
export { documentExample } from './v1/document/example';
