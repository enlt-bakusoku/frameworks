const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { prepareTaskRun, summarizeSchedules, summarizeTasks } = require('../dist/index.js');

function task(overrides = {}) {
  return {
    id: 'user-notice',
    name: 'ユーザー通知',
    description: '見本',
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
    ...overrides,
  };
}

describe('summarizeTasks', () => {
  it('exposes fields for the admin form', () => {
    const [summary] = summarizeTasks([task()]);
    assert.equal(summary.fields[0].type, 'user');
    assert.equal(summary.fields[0].required, true);
    assert.equal(summary.fields[1].options[1].value, 'digest');
  });
});

describe('summarizeSchedules', () => {
  it('keeps the cron, time zone, and task registration', () => {
    const [summary] = summarizeSchedules([{
      id: 'daily',
      schedule: '0 3 * * *',
      timeZone: 'Asia/Tokyo',
      tasks: [{ id: 'daily-marker', taskId: 'daily-marker', data: () => ({}) }],
    }]);
    assert.deepEqual(summary, {
      id: 'daily',
      schedule: '0 3 * * *',
      timeZone: 'Asia/Tokyo',
      registrations: [{ id: 'daily-marker', taskId: 'daily-marker' }],
    });
  });
});

describe('prepareTaskRun', () => {
  const now = new Date('2026-12-02T03:00:00.000Z');

  it('keeps declared fields and the caller execution id', () => {
    const input = prepareTaskRun([task()], {
      executionId: 'user-notice_once',
      taskType: 'user-notice',
      data: { userId: 'uid-1', kind: 'digest', extra: 'no' },
      scheduleTime: '2026-12-02T09:00:00+09:00',
    }, now);
    assert.equal(input.executionId, 'user-notice_once');
    assert.equal(input.taskType, 'user-notice');
    assert.deepEqual(input.data, { userId: 'uid-1', kind: 'digest' });
    assert.equal(input.scheduleTime.toISOString(), '2026-12-02T00:00:00.000Z');
  });

  it('omits scheduleTime when the caller does', () => {
    const input = prepareTaskRun([task()], {
      executionId: 'user-notice_once',
      taskType: 'user-notice',
      data: { userId: 'uid-1', kind: 'meal-reminder' },
    }, now);
    assert.equal(input.scheduleTime, undefined);
  });

  it('rejects a missing select value, an unknown option, and a far schedule', () => {
    assert.throws(
      () => prepareTaskRun([task()], {
        executionId: 'user-notice_once',
        taskType: 'user-notice',
        data: { userId: 'uid-1' },
      }, now),
      /種別が必要です/,
    );
    assert.throws(
      () => prepareTaskRun([task()], {
        executionId: 'user-notice_once',
        taskType: 'user-notice',
        data: { userId: 'uid-1', kind: 'other' },
      }, now),
      /候補から選んでください/,
    );
    assert.throws(
      () => prepareTaskRun([task()], {
        executionId: 'user-notice_once',
        taskType: 'user-notice',
        data: { userId: 'uid-1', kind: 'digest' },
        scheduleTime: '2027-02-02T00:00:00.000Z',
      }, now),
      /30日以内/,
    );
  });
});
