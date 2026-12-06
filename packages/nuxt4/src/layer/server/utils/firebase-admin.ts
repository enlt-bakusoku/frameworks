import { initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

let app: App | null = null

/** 初期化済みの Firebase Admin アプリを取得し、必要なら初期化する。 */
function getFirebaseAdminApp(): App {
  if (app) return app
  app = initializeApp()
  return app
}

/** Firebase Admin SDK の認証クライアントを取得する。 */
export function getAdminAuth() {
  return getAuth(getFirebaseAdminApp())
}

/** Firebase Admin SDK の Firestore クライアントを取得する。 */
export function getAdminFirestore() {
  return getFirestore(getFirebaseAdminApp())
}
