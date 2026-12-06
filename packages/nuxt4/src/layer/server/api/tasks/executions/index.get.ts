import { tasksCatalog } from '#bakusoku/tasks-catalog'
import { listExecutions, subjectName } from '@enlt-bakusoku/functions/enqueue-task'
import { assertTasksAdmin } from '../../../utils/tasks-gateway'

/** 管理者向けにタスクやマイグレーションの実行履歴を返す。 */
export default defineEventHandler(async (event) => {
  await assertTasksAdmin(event)
  const query = getQuery(event)
  const kind = query.kind === 'task' || query.kind === 'migration' ? query.kind : undefined
  const subjectId = typeof query.subjectId === 'string' && query.subjectId.trim() !== ''
    ? query.subjectId
    : undefined
  const catalog = tasksCatalog()
  const rows = await listExecutions(50, kind, subjectId)
  return {
    success: true,
    data: rows.map(row => ({
      ...row,
      name: subjectName(row, catalog.tasks ?? [], catalog.migrations ?? []),
    })),
  }
})
