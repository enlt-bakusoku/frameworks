import { createRequire } from 'node:module';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('seed は Firestore エミュレータでのみ実行できます。');
  process.exit(1);
}

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-no-project' });
await getFirestore().collection('_playground').doc('marker').set({
  seededAt: new Date(),
  source: 'seed',
});
console.log('seeded _playground/marker');
