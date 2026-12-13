import { resolveStalledMigrationPlan } from '@enlt-bakusoku/functions/enqueue-task'
import { createError, defineEventHandler, readBody } from 'h3'
import { assertMigrationsAdmin, rethrowExecutionError } from '../../../utils/tasks-gateway'

/** 管理者が確認した適用状態を記録し、停止した計画を終了する。 */
export default defineEventHandler(async (event) => {
  const admin = await assertMigrationsAdmin(event)
  const body = await readBody(event)
  const executionId = typeof body?.executionId === 'string' ? body.executionId.trim() : ''
  const applied: unknown = body?.applied
  if (!executionId || (applied !== undefined && typeof applied !== 'boolean')) {
    throw createError({ statusCode: 400, message: '実行IDと確認した適用状態を確認してください。' })
  }
  try {
    await resolveStalledMigrationPlan({ executionId, applied, actorUid: admin.uid })
    return { success: true }
  } catch (error) {
    rethrowExecutionError(error)
  }
})
