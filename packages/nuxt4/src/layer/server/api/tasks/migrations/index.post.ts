import { tasksCatalog } from '#bakusoku/tasks-catalog'
import { enqueueMigration } from '@enlt-bakusoku/functions/enqueue-task'
import { createError, defineEventHandler, readBody } from 'h3'
import { assertMigrationsAdmin, rethrowExecutionError } from '../../../utils/tasks-gateway'

/** 管理者からのマイグレーション移動依頼を検証し、最初の版をキューに登録する。 */
export default defineEventHandler(async (event) => {
  const admin = await assertMigrationsAdmin(event)
  const body = await readBody(event)
  const executionId = typeof body?.executionId === 'string' ? body.executionId.trim() : ''
  const targetId = typeof body?.targetId === 'string' ? body.targetId.trim() : ''
  const direction = body?.direction === 'down' ? 'down' : 'up'
  if (!executionId || (direction === 'up' && !targetId)) {
    throw createError({ statusCode: 400, message: '実行IDと到達するバージョンが必要です。' })
  }
  try {
    const result = await enqueueMigration({
      catalog: tasksCatalog().migrations ?? [],
      executionId,
      targetId,
      direction,
      actorUid: admin.uid,
    })
    return { success: true, data: result }
  } catch (error) {
    rethrowExecutionError(error)
  }
})
