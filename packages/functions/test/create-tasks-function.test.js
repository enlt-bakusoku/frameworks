const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildEnqueueOptions,
  buildTaskId,
  createTasksFunction,
  PermanentTaskError,
  TASK_IMMEDIATE_THRESHOLD_MS,
  tasksQueueResourceName,
} = require('../dist/index.js');

function binding(execute = async () => ({ success: true, message: 'ok' }), task = {}) {
  return {
    tasks: [{
      id: 'user-notice',
      name: 'ユーザー通知',
      description: '見本',
      ...task,
    }],
    handlers: [{ id: task.id ?? 'user-notice', execute }],
  };
}

describe('createTasksFunction', () => {
  it('shares one queue configuration', () => {
    const fn = createTasksFunction(binding());
    assert.deepEqual(fn.__endpoint.region, ['asia-northeast1']);
    assert.equal(fn.__endpoint.timeoutSeconds, 540);
    assert.equal(fn.__endpoint.availableMemoryMb, 256);
    assert.equal(fn.__endpoint.taskQueueTrigger.retryConfig.maxAttempts, 10);
    assert.equal(fn.__endpoint.taskQueueTrigger.retryConfig.minBackoffSeconds, 30);
    assert.equal(fn.__endpoint.taskQueueTrigger.rateLimits.maxConcurrentDispatches, 80);
  });

  it('does not throw when the payload has no execution', async () => {
    const fn = createTasksFunction(binding());
    await fn.run({ data: { userId: 'uid-1' } });
    await fn.run({ data: null });
  });

  it('rejects a duplicate, a missing handler, or an invalid id at startup', () => {
    const task = { id: 'user-notice', name: 'ユーザー通知', description: '見本' };
    const handler = { id: 'user-notice', execute: async () => ({ success: true, message: 'ok' }) };
    assert.throws(() => createTasksFunction({ tasks: [task, task], handlers: [handler] }), /Duplicate task id/);
    assert.throws(() => createTasksFunction({ tasks: [task], handlers: [] }), /has no handler/);
    assert.throws(
      () => createTasksFunction({ tasks: [task], handlers: [handler, handler] }),
      /Duplicate task handler/,
    );
    const migration = { id: '001-seed', name: 'Seed', description: '', reversible: true };
    const migrationHandler = { id: '001-seed', execute: async () => ({ success: true, message: 'ok' }) };
    assert.throws(
      () => createTasksFunction({
        tasks: [task],
        handlers: [handler],
        migrations: [migration],
        migrationHandlers: [migrationHandler],
      }),
      /rollback does not match the catalog/,
    );
    assert.throws(
      () => createTasksFunction({
        tasks: [{ ...task, id: 'UserNotice' }],
        handlers: [{ ...handler, id: 'UserNotice' }],
      }),
      /Task id/,
    );
  });

  it('rejects a select field without options', () => {
    assert.throws(
      () => createTasksFunction(binding(undefined, {
        fields: [{ key: 'kind', label: '種別', type: 'select' }],
      })),
      /needs options/,
    );
  });

  it('treats an argument error as permanent', async () => {
    const fn = createTasksFunction(binding(async () => {
      throw new PermanentTaskError('bad arguments');
    }));
    const firestore = require('firebase-admin/firestore');
    const records = new Map();
    firestore.getFirestore = () => ({
      collection(name) {
        return { doc: (id) => ({ id, path: `${name}/${id}` }) };
      },
      async runTransaction(callback) {
        return callback({
          get: async (ref) => ({ data: () => records.get(ref.path) }),
          update: (ref, value) => records.set(ref.path, { ...records.get(ref.path), ...value }),
        });
      },
    });
    records.set('bksk_task/manual-1', {
      request: {
        executionId: 'manual-1',
        payload: { kind: 'task', taskType: 'user-notice', data: {} },
        source: 'manual',
        scheduleTime: null,
      },
      status: 'accepted',
      attempts: 0,
    });
    await fn.run({
      data: { executionId: 'manual-1', kind: 'task', taskType: 'user-notice', data: {} },
    });
    assert.equal(records.get('bksk_task/manual-1').status, 'failed');
    assert.equal(records.get('bksk_task/manual-1').attempts, 1);
  });
});

describe('enqueue task ids and schedule options', () => {
  it('builds a task id and the default queue path', () => {
    assert.equal(
      buildTaskId(['user-notice', 'uid-1', '20261202', '0900']),
      'user-notice_uid-1_20261202_0900',
    );
    assert.equal(tasksQueueResourceName(), 'locations/asia-northeast1/functions/tasks');
    assert.throws(() => buildTaskId(['user notice']), /Task id part/);
    assert.throws(() => buildTaskId([]), /parts are required/);
  });

  it('uses delay 0 when the time is due or omitted, and scheduleTime when it is later', () => {
    const due = buildEnqueueOptions(new Date(Date.now() + TASK_IMMEDIATE_THRESHOLD_MS - 50), 'user-notice_uid-1');
    assert.equal(due.scheduleDelaySeconds, 0);
    assert.equal(due.id, 'user-notice_uid-1');
    assert.equal(due.dispatchDeadlineSeconds, 600);
    assert.equal(due.scheduleTime, undefined);

    const later = new Date(Date.now() + 60_000);
    const scheduled = buildEnqueueOptions(later, 'user-notice_uid-1');
    assert.equal(scheduled.scheduleTime, later);
    assert.equal(scheduled.scheduleDelaySeconds, undefined);

    const immediate = buildEnqueueOptions(undefined, 'user-notice_uid-1');
    assert.equal(immediate.scheduleDelaySeconds, 0);
  });

  it('rejects a bad deadline, a bad id, and an invalid date', () => {
    assert.throws(() => buildEnqueueOptions(new Date(), 'bad id'), /Task id/);
    assert.throws(() => buildEnqueueOptions(new Date('not-a-date'), 'user-notice_uid-1'), /scheduleTime/);
    assert.throws(
      () => buildEnqueueOptions(new Date(Date.now() + 60_000), 'user-notice_uid-1', 10),
      /dispatchDeadlineSeconds/,
    );
  });
});
