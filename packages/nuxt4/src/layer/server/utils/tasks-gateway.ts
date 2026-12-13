import { createError, type H3Event } from 'h3'
import {
  ExecutionConflictError,
  TaskRunError,
} from '@enlt-bakusoku/functions/enqueue-task'
import { assertSessionAdmin } from './admin-access'

/** タスク管理機能が有効であることを検証する。 */
export function assertTasksEnabled() {
  const config = useRuntimeConfig()
  if (!config.public.tasksEnabled) {
    throw createError({ statusCode: 404, message: 'Tasks は有効ではありません。' })
  }
}

/** リクエストの認証情報を取得し、タスク管理を行える権限を検証する。 */
export async function assertTasksAdmin(event: H3Event) {
  assertTasksEnabled()
  return assertSessionAdmin(event)
}

/** マイグレーションを操作できる管理者であることを確認する。 */
export async function assertMigrationsAdmin(event: H3Event) {
  const admin = await assertTasksAdmin(event)
  if (!admin.canRunMigrations) {
    throw createError({ statusCode: 403, message: 'マイグレーション実行権限が必要です。' })
  }
  return admin
}

/** タスク実行時の例外を API の HTTP エラーに変換する。 */
export function rethrowExecutionError(error: unknown): never {
  if (isHttpError(error)) {
    throw error
  }
  if (isConflict(error)) {
    if (error.reason === 'recovery') throw createError({ statusCode: 409, message: error.message })
    const message = error.reason === 'started'
      ? '開始済みの実行は取り消せません。'
      : error.reason === 'locked'
        ? '別のマイグレーション実行が進行中です。'
        : '同じ実行IDに別の要求が結びついています。'
    throw createError({ statusCode: 409, message })
  }
  if (error instanceof TaskRunError || (error instanceof Error && error.name === 'TaskRunError')) {
    throw createError({ statusCode: 400, message: error.message })
  }
  if (error instanceof RangeError) {
    throw createError({ statusCode: 400, message: '実行時刻は30日以内にしてください。' })
  }
  if (error instanceof TypeError) {
    throw createError({ statusCode: 400, message: error.message || '実行要求の形式が正しくありません。' })
  }
  throw error
}

/** 実行の状態や ID の競合を示すエラーか判定する。 */
function isConflict(error: unknown): error is ExecutionConflictError {
  return error instanceof ExecutionConflictError
    || (error instanceof Error && error.name === 'ExecutionConflictError')
}

/** HTTP ステータスを持つエラーか判定する。 */
function isHttpError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'statusCode' in error
}
