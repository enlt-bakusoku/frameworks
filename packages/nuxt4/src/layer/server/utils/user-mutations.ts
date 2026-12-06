import { createError, isError } from 'h3'
import type { Auth } from 'firebase-admin/auth'
import type { Firestore } from 'firebase-admin/firestore'

/** Firebase Admin SDK のエラーコードを取り出す。 */
export function firebaseUserErrorCode(error: unknown) {
  const value = error as { code?: string, errorInfo?: { code?: string } } | null
  return value?.code ?? value?.errorInfo?.code
}

/** 削除済みのアカウントを含め、UID で現在の Auth アカウントを確認する。 */
export async function findAuthUser(auth: Pick<Auth, 'getUser'>, uid: string) {
  try {
    return await auth.getUser(uid)
  } catch (error) {
    if (firebaseUserErrorCode(error) === 'auth/user-not-found') return null
    throw error
  }
}

/** メールアドレスで現在の Auth アカウントを確認する。 */
export async function findAuthUserByEmail(auth: Pick<Auth, 'getUserByEmail'>, email: string) {
  try {
    return await auth.getUserByEmail(email)
  } catch (error) {
    if (firebaseUserErrorCode(error) === 'auth/user-not-found') return null
    throw error
  }
}

/**
 * プロフィールを持たないパスワードアカウントだけを、同じメールでの登録再開に使う。
 * 無効化済みのアカウントと、Google など他のログイン方法は引き継がない。
 */
export function isRecoverableAuthOrphan(user: { disabled?: boolean, providerData?: { providerId: string }[] }) {
  if (user.disabled) return false
  const providers = user.providerData ?? [{ providerId: 'password' }]
  return providers.length > 0 && providers.every(provider => provider.providerId === 'password')
}

/** すでに Auth から削除されている場合も、トークンの失効が完了したものとして扱う。 */
export async function revokeAuthUser(auth: Pick<Auth, 'revokeRefreshTokens'>, uid: string) {
  try {
    await auth.revokeRefreshTokens(uid)
  } catch (error) {
    if (firebaseUserErrorCode(error) !== 'auth/user-not-found') throw error
  }
}

/** すでに Auth から削除されている場合も、削除が完了したものとして扱う。 */
export async function removeAuthUser(auth: Pick<Auth, 'deleteUser'>, uid: string) {
  try {
    await auth.deleteUser(uid)
  } catch (error) {
    if (firebaseUserErrorCode(error) !== 'auth/user-not-found') throw error
  }
}

/**
 * この操作で有効な管理者がいなくなる場合は拒否する。
 * 無効化、管理者以外への変更、削除の前に呼ぶ。
 */
export async function assertRetainsActiveAdmin(
  db: Firestore,
  uid: string,
  next: { role?: string, disabled?: boolean, deleting?: boolean },
) {
  const profile = await db.collection('users').doc(uid).get()
  const activeAdmin = profile.exists
    && profile.get('role') === 'admin'
    && profile.get('disabled') !== true
    && profile.get('deletionPending') !== true
  const removesAdmin = next.deleting === true
    || next.disabled === true
    || (next.role !== undefined && next.role !== 'admin')
  if (!activeAdmin || !removesAdmin) return

  const admins = await db.collection('users').where('role', '==', 'admin').get()
  const anotherActiveAdmin = admins.docs.some(doc =>
    doc.id !== uid && doc.get('disabled') !== true && doc.get('deletionPending') !== true,
  )
  if (!anotherActiveAdmin) {
    throw createError({ statusCode: 409, message: '最後の管理者は無効化、権限変更、削除ができません。' })
  }
}

/** 入力エラーを画面向けに変換し、一時的な失敗は再試行できるエラーとして返す。 */
export function userMutationError(error: unknown, fallback: string) {
  if (isError(error)) return error
  switch (firebaseUserErrorCode(error)) {
    case 'auth/user-not-found':
      return createError({ statusCode: 404, message: 'ユーザーが見つかりません。' })
    case 'auth/email-already-exists':
      return createError({ statusCode: 400, message: 'このメールアドレスは既に使用されています。' })
    case 'auth/invalid-email':
      return createError({ statusCode: 400, message: 'メールアドレスの形式が正しくありません。' })
    case 'auth/invalid-password':
    case 'auth/weak-password':
      return createError({ statusCode: 400, message: 'パスワードが弱すぎます。' })
    default:
      return createError({ statusCode: 503, message: fallback })
  }
}
