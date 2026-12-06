import type { ScheduleDefinition } from '@enlt-bakusoku/functions';

const dailyTask: ScheduleDefinition = {
  id: 'daily-task',
  schedule: '5 3 * * *',
  timeZone: 'Asia/Tokyo',
  tasks: [
    {
      id: 'daily-marker',
      taskId: 'daily-marker',
      /** スケジュールの予定時刻をタスクの対象日として渡す。 */
      data: (event) => ({ date: event.scheduleTime }),
    },
  ],
};

export default dailyTask;
