import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { createError, defineEventHandler, getHeader, readBody, setResponseHeader } from 'h3'
import { setDebugUserRole } from '../../utils/debug-test-admin'

/** 開発時の Firebase エミュレーターで、認証した本人のロールを変更する。 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const projectId = config.public.vuefire?.config?.projectId
  if (!import.meta.dev || config.public.enableDebug === false || !projectId
    || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const name = `bakusoku-debug-${projectId}`
  const app = getApps().find(app => app.name === name) ?? initializeApp({ projectId }, name)
  const auth = getAuth(app)
  const token = getHeader(event, 'authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) throw createError({ statusCode: 401, message: 'ログインしてください。' })

  let user
  try {
    user = await auth.verifyIdToken(token, true)
  } catch {
    throw createError({ statusCode: 401, message: 'ログイン状態を確認できませんでした。' })
  }

  const role = (await readBody<{ role?: unknown }>(event))?.role
  if (role !== 'admin' && role !== 'user') {
    throw createError({ statusCode: 400, message: 'ロールには admin または user を指定してください。' })
  }
  setResponseHeader(event, 'Cache-Control', 'no-store')
  if (!await setDebugUserRole(getFirestore(app), user.uid, role)) {
    throw createError({ statusCode: 404, message: 'ログイン中のユーザープロフィールが見つかりません。' })
  }
  return { role }
})
