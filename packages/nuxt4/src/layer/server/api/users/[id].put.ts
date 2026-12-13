import { getAdminAuth, getAdminFirestore } from '../../utils/firebase-admin'
import { assertCanManageMigrationAdmin, assertUserAdmin } from '../../utils/admin-access'
import { useBakusokuServerLogger } from '../../utils/logger'
import { assertRetainsActiveAdmin, revokeAuthUser, userMutationError } from '../../utils/user-mutations'
import type { UpdateRequest } from 'firebase-admin/auth'
import { FieldValue, type DocumentSnapshot } from 'firebase-admin/firestore'
import { updateUserSchema, type UpdateUserInput } from '#bakusoku/user-schemas'
import {
  getRouterParam,
  assertMethod,
  defineEventHandler,
  createError,
  readBody
} from 'h3'

/**
 * PUT /api/users/:id — ユーザー更新
 * disabled は Firebase Auth と Firestore の両方へ書く。
 */
export default defineEventHandler(async event => {
  assertMethod(event, 'PUT')
  const admin = await assertUserAdmin(event)
  const logger = useBakusokuServerLogger('users-api')

  const uid = getRouterParam(event, 'id')
  if (!uid) {
    throw createError({ statusCode: 400, message: 'ユーザーIDが指定されていません。' })
  }

  const body = await readBody(event)
  const validationResult = updateUserSchema.safeParse(body)

  if (!validationResult.success) {
    const firstIssue = validationResult.error.issues[0]
    throw createError({
      statusCode: 400,
      message: firstIssue?.message ?? 'バリデーションエラーが発生しました。',
    })
  }

  const validatedData: UpdateUserInput = validationResult.data

  try {
    const auth = getAdminAuth()
    const db = getAdminFirestore()
    const profile = db.collection('users').doc(uid)
    const { email, displayName, disabled, password, role } = validatedData
    await assertRetainsActiveAdmin(db, uid, { role, disabled })
    const previous = await auth.getUser(uid)
    const authUpdate: UpdateRequest = {
      ...(email !== undefined ? { email } : {}),
      ...(displayName !== undefined ? { displayName } : {}),
      ...(disabled !== undefined ? { disabled } : {}),
    }
    const restoresPreviousAuth: UpdateRequest = {
      ...(email !== undefined ? { email: previous.email } : {}),
      ...(displayName !== undefined ? { displayName: previous.displayName } : {}),
      ...(disabled !== undefined ? { disabled: previous.disabled } : {}),
    }

    let authChanged = false
    if (Object.keys(authUpdate).length > 0) {
      const snapshot = await profile.get()
      assertEditableProfile(snapshot)
      assertCanManageMigrationAdmin(admin, snapshot)
      await auth.updateUser(uid, authUpdate)
      authChanged = true
    }
    try {
      // プロフィールを読み直し、同時更新の後でも Auth の現在値を反映する。
      await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(profile)
        assertEditableProfile(snapshot)
        assertCanManageMigrationAdmin(admin, snapshot)
        const current = await auth.getUser(uid)
        tx.update(profile, {
          updatedAt: FieldValue.serverTimestamp(),
          ...(email !== undefined ? { email: current.email ?? '' } : {}),
          ...(displayName !== undefined ? { displayName: current.displayName ?? '' } : {}),
          ...(disabled !== undefined ? { disabled: current.disabled } : {}),
          ...(role !== undefined ? { role } : {}),
        })
      })
    } catch (error) {
      if (authChanged) {
        try {
          await auth.updateUser(uid, restoresPreviousAuth)
        } catch (revertError) {
          logger.error('Failed to restore Auth user after profile update failed', revertError, { uid })
        }
      }
      throw error
    }
    if (password !== undefined) await auth.updateUser(uid, { password })
    const current = await auth.getUser(uid)
    if (current.disabled === true || (role !== undefined && role !== 'admin')) {
      await revokeAuthUser(auth, uid)
    }
    logger.info('User updated successfully', { uid, role: validatedData.role, disabled: validatedData.disabled })

    return { success: true }
  } catch (err: unknown) {
    logger.error('Failed to update user', err, { uid })
    throw userMutationError(err, 'ユーザー情報を保存できませんでした。同じ編集内容でもう一度お試しください。')
  }
})

/** プロフィールの存在と、削除が開始されていないことを確認する。 */
function assertEditableProfile(profile: DocumentSnapshot) {
  if (!profile.exists) throw createError({ statusCode: 404, message: 'ユーザーが見つかりません。' })
  if (profile.get('deletionPending') === true) {
    throw createError({ statusCode: 409, message: 'このユーザーは削除待ちです。' })
  }
}
