import { createError, getCookie, getHeader, type H3Event } from 'h3'
import { getAdminAuth, getAdminFirestore } from './firebase-admin'

/** ユーザー管理のリクエストで、明示的に送られた Firebase ID トークンを検証する。 */
export async function assertUserAdmin(event: H3Event) {
  const token = getHeader(event, 'authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  return assertAdmin(token, token => getAdminAuth().verifyIdToken(token, true))
}

/** SSR セッションで認証された管理者を確認する。 */
export async function assertSessionAdmin(event: H3Event) {
  return assertAdmin(getCookie(event, '__session'), cookie => getAdminAuth().verifySessionCookie(cookie, true))
}

/** トークンの本人確認と、現在のプロフィールによる管理者権限の確認を行う。 */
async function assertAdmin(credential: string | undefined, verify: (value: string) => Promise<{ uid: string }>) {
  if (!credential) {
    throw createError({ statusCode: 401, message: 'ログインが必要です。' })
  }
  let uid: string
  try {
    const decoded = await verify(credential)
    uid = decoded.uid
  } catch {
    throw createError({ statusCode: 401, message: 'ログイン状態を確認できませんでした。' })
  }
  const profile = (await getAdminFirestore().collection('users').doc(uid).get()).data()
  if (profile?.role !== 'admin' || profile.disabled === true) {
    throw createError({ statusCode: 403, message: '管理者だけが操作できます。' })
  }
  return { uid, canRunMigrations: profile.canRunMigrations === true }
}

/** マイグレーション権限を持つアカウントの管理を同じ権限の管理者に限定する。 */
export function assertCanManageMigrationAdmin(
  admin: { canRunMigrations: boolean },
  profile: { get(field: string): unknown },
) {
  if (profile.get('canRunMigrations') === true && !admin.canRunMigrations) {
    throw createError({ statusCode: 403, message: 'このユーザーを変更するにはマイグレーション実行権限が必要です。' })
  }
}
