import { tasksCatalog } from '#bakusoku/tasks-catalog'
import { enqueueTask, prepareTaskRun } from '@enlt-bakusoku/functions/enqueue-task'
import { assertTasksAdmin, rethrowExecutionError } from '../../../utils/tasks-gateway'

/** 管理者からのタスク実行依頼を検証し、キューに登録する。 */
export default defineEventHandler(async (event) => {
  const admin = await assertTasksAdmin(event)
  const body = await readBody(event)
  try {
    const catalog = tasksCatalog().tasks ?? []
    const prepared = prepareTaskRun(catalog, body)
    const result = await enqueueTask({
      catalog,
      executionId: prepared.executionId,
      taskType: prepared.taskType,
      data: prepared.data,
      source: 'manual',
      actorUid: admin.uid,
      ...(prepared.scheduleTime ? { scheduleTime: prepared.scheduleTime } : {}),
    })
    return { success: true, data: result }
  } catch (error) {
    rethrowExecutionError(error)
  }
})
