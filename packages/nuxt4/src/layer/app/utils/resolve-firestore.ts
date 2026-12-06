import type { FirebaseApp } from 'firebase/app'
import { getFirestore } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { useNuxtApp } from 'nuxt/app'

/**
 * nuxt-vuefire の `$firebaseApp` から Firestore を取得する。
 *
 * Pinia / middleware では `getCurrentInstance()` が無いことがあり、
 * `useFirebaseApp()` → `getApp()` が `[DEFAULT]` を探して `app/no-app` になる。
 * sessionCookie 成功時の SSR App 名は `auth:{uid}:...` のため `$firebaseApp` を使う。
 */
export function resolveFirestore(): Firestore | null {
  const app = useNuxtApp().$firebaseApp as FirebaseApp | undefined
  if (!app) {
    useBakusokuLogger('firestore').warn('$firebaseApp missing')
    return null
  }
  return getFirestore(app)
}
