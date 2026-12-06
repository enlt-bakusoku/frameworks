import { createRequire } from 'node:module';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('reset は Firestore エミュレータでのみ実行できます。');
  process.exit(1);
}

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-no-project' });
const db = getFirestore();
const migrationIds = [
  '001-seed-playground-marker',
  '002-playground-marker-step',
  '003-playground-marker-flag',
];
await db.collection('_playground').doc('marker').delete();
await Promise.all(migrationIds.map((id) => db.collection('bksk_migrations').doc(id).delete()));
console.log('reset playground marker and migration records');
