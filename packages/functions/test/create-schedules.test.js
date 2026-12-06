const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createSchedules, scheduleExecutionId, summarizeSchedules } = require('../dist/index.js');

const catalog = [{ id: 'daily-marker', name: '定期実行の見本', description: '見本' }];

function triggerOf(fn) {
  return fn.__endpoint.scheduleTrigger;
}

describe('createSchedules', () => {
  it('exports one function per schedule id, with cron and time zone', () => {
    const schedule = createSchedules([{
      id: 'daily',
      schedule: '  0 3 * * *  ',
      timeZone: 'Asia/Tokyo',
      tasks: [{
        id: 'daily-marker',
        taskId: 'daily-marker',
        data: () => ({}),
      }],
    }], catalog);
    const fn = schedule.daily;
    assert.equal(Object.keys(schedule).join(','), 'daily');
    assert.equal(triggerOf(fn).schedule, '0 3 * * *');
    assert.equal(triggerOf(fn).timeZone, 'Asia/Tokyo');
    assert.equal(triggerOf(fn).retryConfig.retryCount, 3);
    assert.equal(fn.__endpoint.timeoutSeconds, 60);
  });

  it('derives a stable execution id from the planned time and registration', () => {
    const first = scheduleExecutionId('daily', '2026-12-02T18:00:00.000Z', 'daily-marker');
    assert.equal(first, scheduleExecutionId('daily', '2026-12-02T18:00:00.000Z', 'daily-marker'));
    assert.notEqual(first, scheduleExecutionId('daily', '2026-12-03T18:00:00.000Z', 'daily-marker'));
    assert.match(first, /^[a-f0-9]{64}$/);
  });

  it('runs an inline schedule without a task catalog and propagates failures', async () => {
    const event = { scheduleTime: '2026-12-02T18:00:00.000Z' };
    const calls = [];
    const definition = {
      id: 'daily',
      schedule: '0 3 * * *',
      timeZone: 'Asia/Tokyo',
      async execute(input) {
        calls.push(input);
        throw new Error('schedule failed');
      },
    };
    const { daily } = createSchedules([definition], []);
    await assert.rejects(() => daily.run(event), /schedule failed/);
    assert.deepEqual(calls, [event]);
    assert.deepEqual(summarizeSchedules([definition])[0].registrations, []);
  });

  it('rejects a schedule that does not point at the catalog', () => {
    assert.throws(() => createSchedules([{
      id: 'daily',
      schedule: '0 3 * * *',
      timeZone: 'Asia/Tokyo',
      tasks: [{ id: 'missing', taskId: 'missing', data: () => ({}) }],
    }], catalog), /unknown task/);
    assert.throws(() => createSchedules([{
      id: 'daily',
      schedule: '0 3 * * *',
      timeZone: '',
      tasks: [{ id: 'daily-marker', taskId: 'daily-marker', data: () => ({}) }],
    }], catalog), /time zone/);
  });
});
