import { randomUUID } from 'node:crypto'
import { createUserSchema } from '#bakusoku/user-schemas'
import type { Auth, UserRecord } from 'firebase-admin/auth'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { assertUserAdmin } from '../../utils/admin-access'
import { getAdminAuth, getAdminFirestore } from '../../utils/firebase-admin'
import { useBakusokuServerLogger } from '../../utils/logger'
import {
  findAuthUser,
  findAuthUserByEmail,
  isRecoverableAuthOrphan,
  removeAuthUser,
  userMutationError,
} from '../../utils/user-mutations'
import {
  assertMethod,
  defineEventHandler,
  createError,
  getHeader,
  readBody
} from 'h3'
/**
 * POST /api/users — ユーザー作成（スターター提供）
 */
export default defineEventHandler(async event => {
  assertMethod(event, 'POST')
  const logger = useBakusokuServerLogger('users-api')

  const body = await readBody(event)
  const validationResult = createUserSchema.safeParse(body)

  if (!validationResult.success) {
    const firstIssue = validationResult.error.issues[0]
    throw createError({
      statusCode: 400,
      message: firstIssue?.message ?? 'バリデーションエラーが発生しました。',
    })
  }

  const validatedData = validationResult.data
  const role = validatedData.role ?? 'user'
  // 公開登録では一般ユーザーだけを作る。管理者として作る場合と、ログイン中の作成は管理者だけ。
  const administrator = role !== 'user' || Boolean(getHeader(event, 'authorization'))
  if (administrator) await assertUserAdmin(event)

  const issuedUid = randomUUID()
  let uid: string = issuedUid
  try {
    const auth = getAdminAuth()
    const db = getAdminFirestore()
    const resolved = await resolveRegistrationUid(auth, db, issuedUid, validatedData, role, administrator)
    uid = resolved.uid
    const userRef = db.collection('users').doc(uid)
    const { password: _password, canRunMigrations: _canRunMigrations, ...userData } =
      validatedData as typeof validatedData & { canRunMigrations?: unknown }

    try {
      await userRef.create({
        ...userData,
        uid,
        role,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
    } catch (error) {
      // 書き込みが反映済みなら、そのアカウントを削除せずに登録を完了する。
      let profile
      try {
        profile = await userRef.get()
      } catch (readError) {
        // Firestore 全体に接続できない場合も、今回作成した Auth アカウントは取り消す。
        await removeAuthUser(auth, uid)
        await userRef.delete()
        throw readError
      }
      if (!profile.exists) {
        await removeAuthUser(auth, uid)
        throw error
      }
      if (profile.get('uid') !== uid || profile.get('role') !== role || profile.get('email') !== validatedData.email) throw error
    }
    logger.info('User created successfully', {
      uid,
      email: validatedData.email,
      role,
      recovered: resolved.recovered,
    })
    return { uid }
  } catch (err: unknown) {
    logger.error('Failed to create user', err, { uid })
    throw userMutationError(err, 'ユーザーを登録できませんでした。時間をおいて再度お試しください。')
  }
})

type RegistrationAccount = {
  email: string
  password: string
  displayName: string
}

/**
 * 未確認のパスワードアカウントは、同じメールでの再登録でパスワードを引き取る。
 * 確認済みのアカウントはパスワードを変えず、プロフィールが無いときだけログインで作成する。
 */
async function resolveRegistrationUid(
  auth: Auth,
  db: Firestore,
  issuedUid: string,
  data: RegistrationAccount,
  role: string,
  emailVerified: boolean,
) {
  const existing = await findAuthUserByEmail(auth, data.email)
  if (existing) {
    await adoptUnverifiedPasswordAccount(auth, db, existing, data, emailVerified)
    return { uid: existing.uid, recovered: true }
  }

  const matches = await db.collection('users').where('email', '==', data.email).limit(2).get()
  if (matches.size > 1) throw emailAlreadyUsed()
  const profileUid = matches.docs[0]?.id
  if (!profileUid) {
    await createAuthUser(auth, issuedUid, data, emailVerified)
    return { uid: issuedUid, recovered: false }
  }

  const reusedUid = await recoverProfileWithoutAuth(auth, db, profileUid, data, role)
  const uid = reusedUid ?? issuedUid
  await createAuthUser(auth, uid, data, emailVerified)
  return { uid, recovered: true }
}

/**
 * メール未確認のパスワードアカウントだけ、今回のパスワードと表示名で登録を続ける。
 * 確認済みでプロフィールが無いアカウントは、パスワードを変えずにログインへ戻す。
 */
async function adoptUnverifiedPasswordAccount(
  auth: Auth,
  db: Firestore,
  existing: UserRecord,
  data: RegistrationAccount,
  emailVerified: boolean,
) {
  const profileRef = db.collection('users').doc(existing.uid)
  const profile = await profileRef.get()
  if (profile.exists && profile.get('deletionPending') === true) throw deletionPendingError()
  if (existing.emailVerified === true) {
    if (profile.exists) throw emailAlreadyUsed()
    throw verifiedAccountNeedsLogin()
  }
  if (!isRecoverableAuthOrphan(existing)) throw emailAlreadyUsed()
  if (profile.exists && (profile.get('role') !== 'user' || profile.get('canRunMigrations') === true)) throw emailAlreadyUsed()
  if (profile.exists) {
    await profileRef.update({
      displayName: data.displayName,
      email: data.email,
      updatedAt: FieldValue.serverTimestamp(),
    })
  }
  await auth.updateUser(existing.uid, {
    email: data.email,
    password: data.password,
    displayName: data.displayName,
    ...(emailVerified ? { emailVerified: true } : {}),
  })
}

/**
 * Auth がないプロフィールを、同じ権限の登録として再開する。
 * 削除待ちで Auth も消えている場合は、残りを消して新しいアカウントを作る。
 */
async function recoverProfileWithoutAuth(
  auth: Auth,
  db: Firestore,
  profileUid: string,
  data: RegistrationAccount,
  role: string,
) {
  const profile = db.collection('users').doc(profileUid)
  const linked = await findAuthUser(auth, profileUid)
  const snapshot = await profile.get()
  if (!snapshot.exists) return null
  if (snapshot.get('canRunMigrations') === true) throw emailAlreadyUsed()

  if (snapshot.get('deletionPending') === true) {
    if (linked) throw deletionPendingError()
    await db.runTransaction(async (tx) => {
      const current = await tx.get(profile)
      if (current.get('deletionPending') === true) tx.delete(profile)
    })
    if ((await profile.get()).exists) throw emailAlreadyUsed()
    return null
  }

  // 別メールの Auth が残っている、または権限が違うプロフィールは引き継がない。
  if (linked || snapshot.get('role') !== role) throw emailAlreadyUsed()
  await profile.update({
    uid: profileUid,
    displayName: data.displayName,
    email: data.email,
    updatedAt: FieldValue.serverTimestamp(),
  })
  return profileUid
}

/** 作成レスポンスが失われても、今回の UID とメールのアカウントだけを引き継ぐ。 */
async function createAuthUser(auth: Auth, uid: string, data: RegistrationAccount, emailVerified: boolean) {
  try {
    await auth.createUser({
      uid,
      email: data.email,
      password: data.password,
      displayName: data.displayName,
      emailVerified,
    })
  } catch (error) {
    const created = await findAuthUser(auth, uid)
    if (!created || created.email !== data.email) throw error
  }
}

function emailAlreadyUsed() {
  return Object.assign(new Error('The email address is already in use by another account.'), {
    code: 'auth/email-already-exists',
  })
}

function deletionPendingError() {
  return createError({ statusCode: 409, message: 'このユーザーは削除待ちです。' })
}

function verifiedAccountNeedsLogin() {
  return createError({ statusCode: 409, message: 'このメールアドレスは確認済みです。ログインしてください。' })
}
