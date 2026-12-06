const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextMigrationStep, planMigrationMove } = require('../dist/index.js');

const catalog = [
  { id: '001-a', reversible: true },
  { id: '002-b', reversible: true },
  { id: '003-c', reversible: false },
];

function states(values) {
  return new Map(Object.entries(values));
}

test('up starts after the applied prefix and stops at the target', () => {
  const plan = planMigrationMove({
    catalog,
    states: states({ '001-a': 'succeeded' }),
    direction: 'up',
    targetId: '003-c',
  });
  assert.deepEqual(plan.steps, ['002-b', '003-c']);
});

test('up refuses a hole, a running migration, and a target already passed', () => {
  assert.throws(() => planMigrationMove({
    catalog,
    states: states({ '001-a': 'succeeded', '003-c': 'succeeded' }),
    direction: 'up',
    targetId: '003-c',
  }), /適用順が崩れています/);
  assert.throws(() => planMigrationMove({
    catalog,
    states: states({ '002-b': 'running' }),
    direction: 'up',
    targetId: '003-c',
  }), /実行中/);
  assert.throws(() => planMigrationMove({
    catalog,
    states: states({ '001-a': 'succeeded', '002-b': 'succeeded' }),
    direction: 'up',
    targetId: '001-a',
  }), /指定より先まで適用済み/);
});

test('down keeps the target and refuses a migration that cannot roll back', () => {
  const plan = planMigrationMove({
    catalog,
    states: states({ '001-a': 'succeeded', '002-b': 'succeeded' }),
    direction: 'down',
    targetId: '001-a',
  });
  assert.deepEqual(plan.steps, ['002-b']);
  assert.throws(() => planMigrationMove({
    catalog,
    states: states({ '001-a': 'succeeded', '002-b': 'succeeded', '003-c': 'succeeded' }),
    direction: 'down',
    targetId: '001-a',
  }), /003-c は戻せない/);
  const all = planMigrationMove({
    catalog: catalog.slice(0, 2),
    states: states({ '001-a': 'succeeded', '002-b': 'succeeded' }),
    direction: 'down',
    targetId: '',
  });
  assert.deepEqual(all.steps, ['002-b', '001-a']);
});

test('the next step stays inside the target', () => {
  const ids = ['001-a', '002-b', '003-c'];
  assert.equal(nextMigrationStep(ids, '001-a', 'up', '003-c'), '002-b');
  assert.equal(nextMigrationStep(ids, '003-c', 'up', '003-c'), null);
  assert.equal(nextMigrationStep(ids, '003-c', 'down', '001-a'), '002-b');
  assert.equal(nextMigrationStep(ids, '002-b', 'down', '001-a'), null);
  assert.equal(nextMigrationStep(ids, '002-b', 'down', ''), '001-a');
  assert.equal(nextMigrationStep(ids, '001-a', 'down', ''), null);
});
