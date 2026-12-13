import { cancelExecution } from '@enlt-bakusoku/functions/enqueue-task'
import { assertTasksAdmin, rethrowExecutionError } from '../../../utils/tasks-gateway'

/** 管理者からの実行の取り消し要求を処理する。 */
export default defineEventHandler(async (event) => {
  const admin = await assertTasksAdmin(event)
  const body = await readBody(event)
  const executionId = typeof body?.executionId === 'string' ? body.executionId.trim() : ''
  if (!executionId) {
    throw createError({ statusCode: 400, message: '実行IDが必要です。' })
  }
  try {
    const cancelled = await cancelExecution(executionId, { allowMigration: admin.canRunMigrations })
    if (!cancelled) {
      throw createError({ statusCode: 404, message: '実行が見つかりません。' })
    }
    return { success: true }
  } catch (error) {
    rethrowExecutionError(error)
  }
})
