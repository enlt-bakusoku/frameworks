import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.CLOUD_TASKS_EMULATOR_HOST) {
  console.error('FIRESTORE_EMULATOR_HOST と CLOUD_TASKS_EMULATOR_HOST を設定してください。');
  process.exit(1);
}

const [userId = 'playground-user', kind = 'digest'] = process.argv.slice(2);
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { enqueueTask } = require('@enlt-bakusoku/functions/enqueue-task');
const { taskCatalog } = require('./.output/v1/catalog.generated.js');

initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-no-project' });

const result = await enqueueTask({
  catalog: taskCatalog,
  executionId: randomUUID(),
  taskType: 'user-notice',
  data: { userId, kind },
  source: 'app',
});

console.log(JSON.stringify(result));
