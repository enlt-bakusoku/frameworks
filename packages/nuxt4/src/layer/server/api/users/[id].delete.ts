import { getAdminAuth, getAdminFirestore } from '../../utils/firebase-admin'
import { assertCanManageMigrationAdmin, assertUserAdmin } from '../../utils/admin-access'
import { useBakusokuServerLogger } from '../../utils/logger'
import { assertRetainsActiveAdmin, removeAuthUser, revokeAuthUser, userMutationError } from '../../utils/user-mutations'
import { FieldValue } from 'firebase-admin/firestore'
import {
  getRouterParam,
  assertMethod,
  defineEventHandler,
  createError
} from 'h3'

/**
 * DELETE /api/users/:id — ユーザー削除
 */
export default defineEventHandler(async event => {
  assertMethod(event, 'DELETE')
  const admin = await assertUserAdmin(event)
  const logger = useBakusokuServerLogger('users-api')

  const uid = getRouterParam(event, 'id')
  if (!uid) {
    throw createError({ statusCode: 400, message: 'ユーザーIDが指定されていません。' })
  }

  try {
    const auth = getAdminAuth()
    const db = getAdminFirestore()

    await assertRetainsActiveAdmin(db, uid, { deleting: true })
    const profile = db.collection('users').doc(uid)
    // Auth の削除が失敗しても再試行できるよう、権限を外したプロフィールを残す。
    await db.runTransaction(async (tx) => {
      const current = await tx.get(profile)
      assertCanManageMigrationAdmin(admin, current)
      if (current.exists && current.get('deletionPending') !== true) {
        tx.update(profile, {
          role: FieldValue.delete(),
          disabled: true,
          deletionPending: true,
          updatedAt: FieldValue.serverTimestamp(),
        })
      }
    })
    await revokeAuthUser(auth, uid)
    await removeAuthUser(auth, uid)
    await db.runTransaction(async (tx) => {
      const current = await tx.get(profile)
      if (current.get('deletionPending') === true) tx.delete(profile)
    })
    logger.info('User deleted successfully', { uid })

    return { success: true }
  } catch (err: unknown) {
    logger.error('Failed to delete user', err, { uid })
    throw userMutationError(err, 'ユーザーの削除を完了できませんでした。再度お試しください。')
  }
})
