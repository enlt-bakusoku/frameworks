const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const firestore = require('firebase-admin/firestore');
const functions = require('firebase-admin/functions');
const {
  cancelExecution,
  claimExecution,
  createMigrationRecoverySchedule,
  createSchedules,
  createTasksFunction,
  enqueueExecution,
  enqueueMigration,
  ExecutionConflictError,
  finishExecution,
  getMigrationPlanStatus,
  MIGRATIONS_COLLECTION,
  PermanentTaskError,
  resolveStalledMigrationPlan,
  TASK_EXECUTIONS_COLLECTION,
} = require('../dist/index.js');

const records = new Map();
let deliver;
let deliveries;

function installFirestore() {
  let transactions = Promise.resolve();
  firestore.getFirestore = () => {
    const snapshot = (ref) => ({
      id: ref.id,
      exists: records.has(ref.path),
      data: () => records.get(ref.path),
    });
    const db = {
      collection(name) {
        return {
          doc(id) {
            const ref = { id, path: `${name}/${id}`, firestore: db, get: async () => snapshot(ref) };
            return ref;
          },
        };
      },
      runTransaction(callback) {
        const operation = transactions.then(async () => {
          const writes = [];
          const read = (ref) => {
            assert.equal(writes.length, 0, 'Firestore requires reads before writes');
            return snapshot(ref);
          };
          const result = await callback({
            get: async (ref) => read(ref),
            getAll: async (...refs) => refs.map(read),
            create(ref, value) {
              writes.push(() => {
                assert.equal(records.has(ref.path), false);
                records.set(ref.path, value);
              });
            },
            set(ref, value) {
              writes.push(() => records.set(ref.path, value));
            },
            update(ref, value) {
              writes.push(() => records.set(ref.path, { ...records.get(ref.path), ...value }));
            },
            delete(ref) {
              writes.push(() => records.delete(ref.path));
            },
          });
          writes.forEach(write => write());
          return result;
        });
        transactions = operation.catch(() => {});
        return operation;
      },
    };
    return db;
  };
}

beforeEach(() => {
  records.clear();
  deliver = async () => {};
  deliveries = 0;
  installFirestore();
  functions.getFunctions = () => ({
    taskQueue: () => ({
      enqueue: async (payload) => {
        deliveries += 1;
        await deliver(payload);
      },
      delete: async () => {},
    }),
  });
});

const input = {
  executionId: 'manual-1',
  source: 'manual',
  payload: { kind: 'task', taskType: 'sample', data: { count: 1 } },
};

function ledger(id) {
  return records.get(`${TASK_EXECUTIONS_COLLECTION}/${id}`);
}

function worker(execute, extra = {}) {
  const fn = createTasksFunction({
    tasks: [{ id: 'sample', name: 'Sample', description: '', ...extra.task }],
    handlers: [{ id: 'sample', execute }],
    migrations: extra.migrations ?? [],
    migrationHandlers: extra.migrationHandlers ?? [],
  });
  return (data) => fn.run({
    data,
    id: data.executionId,
    retryCount: 0,
    scheduledTime: '2026-12-02T00:00:00Z',
  });
}

test('an immediate delivery can complete before the enqueue response', async () => {
  let runs = 0;
  deliver = worker(async () => {
    runs += 1;
    return { success: true, message: 'ok' };
  });
  const first = await enqueueExecution(input);
  assert.equal(first.status, 'succeeded');
  assert.deepEqual(await enqueueExecution(input), first);
  assert.equal(deliveries, 1);
  assert.equal(runs, 1);
  await assert.rejects(() => cancelExecution(input.executionId), ExecutionConflictError);
  await assert.rejects(
    () => enqueueExecution({ ...input, payload: { ...input.payload, data: { count: 2 } } }),
    ExecutionConflictError,
  );
});

test('a delivery received after cancellation never calls the handler', async () => {
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution(input);
  assert.equal(await cancelExecution(input.executionId, { allowMigration: false }), true);
  await worker(async () => assert.fail('cancelled task executed'))(payload);
  assert.equal(ledger(input.executionId).status, 'cancelled');
  assert.equal(ledger(input.executionId).attempts, 0);
});

test('a transient failure retries on the same execution and fails on the final attempt', async () => {
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution(input);
  const run = worker(async () => { throw new Error('downstream'); });
  await assert.rejects(() => run(payload), /downstream/);
  assert.equal(ledger(input.executionId).status, 'retrying');
  await assert.rejects(() => run(payload), /downstream/);
  await run(payload);
  assert.equal(ledger(input.executionId).status, 'failed');
  assert.equal(ledger(input.executionId).attempts, 3);
});

test('an expired final attempt becomes unknown instead of running again', async () => {
  let payload;
  let runs = 0;
  deliver = async (value) => { payload = value; };
  await enqueueExecution(input);
  const record = ledger(input.executionId);
  records.set(`${TASK_EXECUTIONS_COLLECTION}/${input.executionId}`, {
    ...record,
    status: 'running',
    attempts: 3,
    leaseUntil: 0,
  });
  await worker(async () => {
    runs += 1;
    return { success: true, message: 'late' };
  })(payload);
  assert.equal(runs, 0);
  assert.equal(ledger(input.executionId).status, 'unknown');
});

test('a scheduled delivery reuses one execution per registration and planned time', async () => {
  const scheduleTime = '2026-12-02T00:00:00.000Z';
  const schedule = createSchedules([{
    id: 'daily',
    schedule: '0 9 * * *',
    timeZone: 'Asia/Tokyo',
    tasks: [{
      id: 'daily-sample',
      taskId: 'sample',
      data: (event) => ({ date: event.scheduleTime }),
    }],
  }], [{ id: 'sample', name: 'Sample', description: '' }]);
  await schedule.daily.run({ scheduleTime });
  await schedule.daily.run({ scheduleTime });
  assert.equal(deliveries, 1);
  assert.equal(records.size, 1);
  assert.equal(ledger([...records.keys()][0].split('/')[1]).request.source, 'schedule');
});

test('the same migration cannot start twice and a finished one is skipped', async () => {
  const migration = {
    executionId: 'mig-1',
    source: 'manual',
    payload: { kind: 'migration', migrationId: '001-seed' },
  };
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution(migration);
  await enqueueExecution({ ...migration, executionId: 'mig-2' });
  const claim = await claimExecution('mig-1');
  await assert.rejects(() => claimExecution('mig-2'), ExecutionConflictError);
  assert.equal(ledger('mig-2').attempts, 0);

  let runs = 0;
  const run = worker(async () => ({ success: true, message: 'task' }), {
    migrations: [{ id: '001-seed', name: 'Seed', description: '' }],
    migrationHandlers: [{
      id: '001-seed',
      execute: async () => {
        runs += 1;
        return { success: true, message: 'migrated' };
      },
    }],
  });
  await finishExecution('mig-1', claim.attemptId, 'succeeded', 'migrated');
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/001-seed`).status, 'succeeded');
  await run({ ...payload, executionId: 'mig-2' });
  assert.equal(runs, 0);
  assert.equal(ledger('mig-2').status, 'succeeded');
  assert.equal(ledger('mig-2').message, '実行済みのためスキップしました');
});

test('rollback removes an applied migration and a permanent failure keeps it applied', async () => {
  const migrationId = '001-seed';
  const binding = {
    migrations: [{ id: migrationId, name: 'Seed', description: '', reversible: true }],
    migrationHandlers: [{
      id: migrationId,
      execute: async () => ({ success: true, message: 'migrated' }),
      rollback: async () => ({ success: true, message: 'rolled back' }),
    }],
  };
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'mig-up',
    source: 'manual',
    payload: { kind: 'migration', migrationId, direction: 'up' },
  });
  await worker(async () => ({ success: true, message: 'task' }), binding)(payload);
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/${migrationId}`).status, 'succeeded');

  await enqueueExecution({
    executionId: 'mig-missing',
    source: 'manual',
    payload: { kind: 'migration', migrationId: '002-other', direction: 'down' },
  });
  assert.equal(await claimExecution('mig-missing'), null);
  assert.equal(ledger('mig-missing').status, 'failed');

  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'mig-down',
    source: 'manual',
    payload: { kind: 'migration', migrationId, direction: 'down' },
  });
  const failing = {
    ...binding,
    migrationHandlers: [{
      id: migrationId,
      execute: async () => ({ success: true, message: 'migrated' }),
      rollback: async () => { throw new PermanentTaskError('undo failed'); },
    }],
  };
  await worker(async () => ({ success: true, message: 'task' }), failing)(payload);
  assert.equal(ledger('mig-down').status, 'failed');
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/${migrationId}`).status, 'succeeded');
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/${migrationId}`).executionId, 'mig-up');

  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'mig-down-2',
    source: 'manual',
    payload: { kind: 'migration', migrationId, direction: 'down' },
  });
  let rolledBack = 0;
  await worker(async () => ({ success: true, message: 'task' }), {
    ...binding,
    migrationHandlers: [{
      id: migrationId,
      execute: async () => ({ success: true, message: 'migrated' }),
      rollback: async () => {
        rolledBack += 1;
        return { success: true, message: 'rolled back' };
      },
    }],
  })(payload);
  assert.equal(rolledBack, 1);
  assert.equal(records.has(`${MIGRATIONS_COLLECTION}/${migrationId}`), false);
  assert.equal(ledger('mig-down-2').status, 'succeeded');
});

test('a range applies the next version only after the current one succeeds', async () => {
  const catalog = [
    { id: '001-a', name: 'A', description: '', reversible: true },
    { id: '002-b', name: 'B', description: '', reversible: true },
  ];
  const ran = [];
  const handlers = catalog.map((entry) => ({
    id: entry.id,
    execute: async () => {
      ran.push(entry.id);
      return { success: true, message: entry.id };
    },
    rollback: async () => {
      ran.push(`undo ${entry.id}`);
      return { success: true, message: `undo ${entry.id}` };
    },
  }));
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'plan-1',
    source: 'manual',
    actorUid: 'admin',
    payload: {
      kind: 'migration',
      migrationId: '001-a',
      direction: 'up',
      targetId: '002-b',
      planId: 'plan-1',
    },
  });
  const run = worker(async () => ({ success: true, message: 'task' }), {
    migrations: catalog,
    migrationHandlers: handlers,
  });
  const first = payload;
  await run(first);
  assert.deepEqual(ran, ['001-a']);
  assert.equal(ledger('plan-1_002-b').request.payload.migrationId, '002-b');
  assert.equal(ledger('plan-1_002-b').request.actorUid, 'admin');
  assert.equal(records.has(`${MIGRATIONS_COLLECTION}/002-b`), false);

  await run(first);
  assert.deepEqual(ran, ['001-a']);
  assert.equal(ledger('plan-1_002-b').status, 'accepted');

  await run({
    executionId: 'plan-1_002-b',
    kind: 'migration',
    migrationId: '002-b',
    direction: 'up',
    targetId: '002-b',
    planId: 'plan-1',
  });
  assert.deepEqual(ran, ['001-a', '002-b']);
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/002-b`).status, 'succeeded');
  assert.equal(ledger('plan-1_003-c'), undefined);

  records.set(`${MIGRATIONS_COLLECTION}/001-a`, { status: 'succeeded', executionId: 'plan-1' });
  records.set(`${MIGRATIONS_COLLECTION}/002-b`, { status: 'succeeded', executionId: 'plan-1_002-b' });
  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'plan-down',
    source: 'manual',
    payload: {
      kind: 'migration',
      migrationId: '002-b',
      direction: 'down',
      targetId: '001-a',
      planId: 'plan-down',
    },
  });
  await run(payload);
  assert.equal(ran.at(-1), 'undo 002-b');
  assert.equal(records.has(`${MIGRATIONS_COLLECTION}/002-b`), false);
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/001-a`).status, 'succeeded');
  assert.equal(ledger('plan-down_001-a'), undefined);
});

const migrationCatalog = ['001-a', '002-b', '003-c'].map(id => ({
  id, name: id, description: '', reversible: true,
}));

function migrationRun(execute, rollback = execute) {
  return worker(async () => assert.fail('expected a migration'), {
    migrations: migrationCatalog,
    migrationHandlers: migrationCatalog.map(({ id }) => ({ id, execute, rollback })),
  });
}

test('accepts one migration plan across competing requests and retains the lock between versions', async () => {
  records.set(`${MIGRATIONS_COLLECTION}/001-a`, { status: 'succeeded' });
  const apply = { catalog: migrationCatalog, executionId: 'apply-plan', targetId: '003-c', actorUid: 'admin' };
  const rollback = { catalog: migrationCatalog, executionId: 'rollback-plan', targetId: '', direction: 'down' };
  const queue = [];
  deliver = async (payload) => { queue.push(payload); };
  const handler = migrationRun(async ({ migrationId }) => ({ success: true, message: migrationId }));

  const [accepted, rejected] = await Promise.allSettled([enqueueMigration(apply), enqueueMigration(rollback)]);
  assert.equal(accepted.status, 'fulfilled');
  assert.deepEqual(accepted.value.steps, ['002-b', '003-c']);
  assert.equal(rejected.status, 'rejected');
  assert.equal(rejected.reason.reason, 'locked');
  assert.equal(ledger('rollback-plan'), undefined);

  await handler(queue.shift());
  assert.equal(ledger('apply-plan').status, 'succeeded');
  assert.deepEqual((await enqueueMigration(apply)).steps, ['002-b', '003-c']);
  await assert.rejects(() => enqueueMigration(rollback), { reason: 'locked' });

  await handler(queue.shift());
  assert.deepEqual((await enqueueMigration(rollback)).steps, ['003-c', '002-b', '001-a']);
});

test('a failed initial enqueue can be retried with its reserved plan or cancelled', async () => {
  const apply = { catalog: migrationCatalog, executionId: 'pending-plan', targetId: '002-b' };
  const alternative = { ...apply, executionId: 'alternative-plan', targetId: '003-c' };
  deliver = async () => { throw new Error('Queue unavailable'); };

  await assert.rejects(() => enqueueMigration(apply), /Queue unavailable/);
  assert.equal(ledger('pending-plan').status, 'pending');
  await assert.rejects(() => enqueueMigration(alternative), { reason: 'locked' });

  deliver = async () => {};
  assert.deepEqual(await enqueueMigration(apply), {
    executionId: 'pending-plan', status: 'accepted', steps: ['001-a', '002-b'],
  });
  assert.equal(await cancelExecution('pending-plan', { allowMigration: false }), false);
  assert.equal(ledger('pending-plan').status, 'accepted');
  assert.equal(await cancelExecution('pending-plan', { allowMigration: true }), true);
  assert.equal((await enqueueMigration(alternative)).status, 'accepted');
});

test('retrying the successful predecessor redelivers a pending next step without reopening the plan', async () => {
  const apply = { catalog: migrationCatalog, executionId: 'resume-plan', targetId: '002-b' };
  let first;
  deliver = async (payload) => { first = payload; };
  await enqueueMigration(apply);

  const ran = [];
  const handler = migrationRun(async ({ migrationId }) => {
    ran.push(migrationId);
    return { success: true, message: migrationId };
  });
  deliver = async () => { throw new Error('Queue unavailable'); };
  await assert.rejects(() => handler(first), /Queue unavailable/);
  assert.equal(ledger(first.executionId).status, 'succeeded');
  assert.equal(ledger('resume-plan_002-b').status, 'pending');

  let next;
  deliver = async (payload) => { next = payload; };
  await handler(first);
  assert.equal(next.executionId, 'resume-plan_002-b');
  assert.deepEqual(ran, ['001-a']);
  assert.equal(await cancelExecution(next.executionId), true);
  await handler(first);
  await handler(next);
  assert.deepEqual(ran, ['001-a']);
  assert.deepEqual((await enqueueMigration({ ...apply, executionId: 'new-plan' })).steps, ['002-b']);
});

test('terminal migration failure releases the plan lock', async () => {
  const apply = { catalog: migrationCatalog, executionId: 'failed-plan', targetId: '002-b' };
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueMigration(apply);
  await migrationRun(async () => { throw new PermanentTaskError('migration failed'); })(payload);

  assert.equal(ledger('failed-plan').status, 'failed');
  assert.equal((await enqueueMigration({ ...apply, executionId: 'second-plan' })).status, 'accepted');
});

/** 台帳を古くして、キューから次の配送が来ない状態を再現する。 */
function ageMigration(executionId, leaseUntil = 0) {
  const updatedAt = new Date(Date.now() - 2 * 60 * 60_000);
  records.set(`${TASK_EXECUTIONS_COLLECTION}/${executionId}`, { ...ledger(executionId), updatedAt, leaseUntil });
}

test('a stalled rollback holds its lock until an operator confirms the data state', async () => {
  const migration = `${MIGRATIONS_COLLECTION}/001-a`;
  const original = { status: 'succeeded', executionId: 'applied-1', executedAt: new Date() };
  records.set(migration, original);
  const rollback = { catalog: migrationCatalog, executionId: 'stalled-down', targetId: '', direction: 'down' };
  await enqueueMigration(rollback);
  const attempt = await claimExecution(rollback.executionId);
  const schedule = createMigrationRecoverySchedule();
  ageMigration(rollback.executionId, Date.now() + 60_000);
  await schedule.run({});
  assert.equal((await getMigrationPlanStatus()).recovery, null);

  ageMigration(rollback.executionId);
  await schedule.run({});
  assert.deepEqual((await getMigrationPlanStatus()).recovery, {
    migrationId: '001-a', direction: 'down', requiresOutcome: true,
  });
  assert.equal(ledger(rollback.executionId).status, 'unknown');
  assert.equal(records.get(migration).status, 'running');
  assert.equal(await finishExecution(rollback.executionId, attempt.attemptId, 'succeeded', 'late'), false);
  assert.equal(await claimExecution(rollback.executionId), null);
  await assert.rejects(() => enqueueMigration({ ...rollback, executionId: 'another' }), { reason: 'recovery' });
  const resolution = { executionId: rollback.executionId, actorUid: 'admin' };
  await assert.rejects(() => resolveStalledMigrationPlan(resolution), TypeError);
  await resolveStalledMigrationPlan({ ...resolution, applied: true });
  assert.equal(await getMigrationPlanStatus(), null);
  assert.equal(records.get(migration).executionId, original.executionId);
  assert.equal(records.get(migration).executedAt, original.executedAt);
  assert.equal(ledger(rollback.executionId).status, 'failed');
  assert.equal(ledger(rollback.executionId).migrationResolution.actorUid, 'admin');
  await assert.rejects(() => resolveStalledMigrationPlan({ ...resolution, applied: false }), { reason: 'recovery' });
  assert.deepEqual((await enqueueMigration({ ...rollback, executionId: 'new-rollback' })).steps, ['001-a']);
});

test('a stopped plan cannot continue on late delivery, even when the last step was recorded as successful', async () => {
  const input = { catalog: migrationCatalog, executionId: 'stalled-up', targetId: '002-b' };
  await enqueueMigration(input);
  const attempt = await claimExecution(input.executionId);
  await finishExecution(input.executionId, attempt.attemptId, 'succeeded', 'applied');
  ageMigration(input.executionId);
  await createMigrationRecoverySchedule().run({});
  assert.equal((await getMigrationPlanStatus()).recovery.requiresOutcome, false);
  await resolveStalledMigrationPlan({ executionId: input.executionId, actorUid: 'admin' });

  await migrationRun(async () => assert.fail('stopped plan ran'))({
    ...attempt.request.payload, executionId: input.executionId,
  });
  assert.equal(ledger('stalled-up_002-b'), undefined);
  assert.deepEqual((await enqueueMigration({ ...input, executionId: 'new-up' })).steps, ['002-b']);
});

test('a delivery that finds the last migration attempt expired keeps the outcome locked for recovery', async () => {
  const input = { catalog: migrationCatalog, executionId: 'attempts-exhausted', targetId: '002-b' };
  await enqueueMigration(input);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.ok(await claimExecution(input.executionId));
    ageMigration(input.executionId);
  }
  assert.equal(await claimExecution(input.executionId), null);
  assert.equal(ledger(input.executionId).status, 'unknown');
  assert.equal((await getMigrationPlanStatus()).executionId, input.executionId);
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/001-a`).status, 'running');

  ageMigration(input.executionId);
  await createMigrationRecoverySchedule().run({});
  await resolveStalledMigrationPlan({ executionId: input.executionId, applied: false, actorUid: 'admin' });
  assert.deepEqual((await enqueueMigration({ ...input, executionId: 'retry-plan' })).steps, ['001-a', '002-b']);
});

test('a stalled second step that was never dispatched can close without changing applied versions', async () => {
  let first;
  deliver = async (payload) => { first = payload; };
  const input = { catalog: migrationCatalog, executionId: 'stalled-next', targetId: '002-b' };
  await enqueueMigration(input);
  let late;
  deliver = async (payload) => { late = payload; throw new Error('Queue unavailable'); };
  const handler = migrationRun(async () => ({ success: true, message: 'applied' }));
  await assert.rejects(() => handler(first), /Queue unavailable/);

  ageMigration(late.executionId);
  const schedule = createMigrationRecoverySchedule();
  await schedule.run({});
  await schedule.run({});
  assert.equal((await getMigrationPlanStatus()).recovery.requiresOutcome, false);
  assert.equal(ledger(late.executionId).status, 'cancelled');
  await resolveStalledMigrationPlan({ executionId: late.executionId, actorUid: 'admin' });
  await handler(first);
  await handler(late);
  assert.equal(deliveries, 2);
  assert.equal(records.get(`${MIGRATIONS_COLLECTION}/001-a`).status, 'succeeded');
  assert.equal(records.has(`${MIGRATIONS_COLLECTION}/002-b`), false);
});

test('a legacy delivery cannot apply a version with a missing prerequisite', async () => {
  let payload;
  deliver = async (value) => { payload = value; };
  await enqueueExecution({
    executionId: 'legacy-plan',
    source: 'manual',
    payload: { kind: 'migration', migrationId: '002-b', direction: 'up', targetId: '003-c', planId: 'legacy-plan' },
  });
  await migrationRun(async () => assert.fail('migration ran out of order'))(payload);
  assert.equal(ledger('legacy-plan').status, 'failed');
});
