import type { Auth } from 'firebase/auth'
import type { FirebaseApp } from 'firebase/app'
import { getCurrentUser } from 'vuefire'
import { useNuxtApp } from 'nuxt/app'

export type ResolvedAuthUser = { uid: string }

/**
 * Firebase Auth の現在ユーザー uid を解決する。
 *
 * 優先順:
 * 1. SSR: `payload.vuefireUser`（sessionCookie → authenticate-user 済み）
 * 2. `$firebaseAuth.authStateReady()` 後の `currentUser`
 * 3. `getCurrentUser(appName)`（`$firebaseApp.name`）
 */
export async function resolveAuthUser(
  nuxtApp: ReturnType<typeof useNuxtApp> = useNuxtApp(),
  firebaseAuth: Auth | undefined = nuxtApp.$firebaseAuth as Auth | undefined,
): Promise<ResolvedAuthUser | null> {
  const side = import.meta.server ? 'server' : 'client'

  // 1) SSR: cookie → signIn 済みのペイロード
  if (import.meta.server) {
    const fromPayload = nuxtApp.payload?.vuefireUser as { uid?: string } | null | undefined
    if (fromPayload?.uid) {
      return { uid: fromPayload.uid }
    }
  }

  // 2) Auth SDK の currentUser
  if (firebaseAuth) {
    await firebaseAuth.authStateReady()
    if (firebaseAuth.currentUser?.uid) {
      return { uid: firebaseAuth.currentUser.uid }
    }
  }

  // 3) VueFire getCurrentUser（アプリ名は $firebaseApp）
  // payload にユーザーがあるときだけ呼ぶ（不要な待ち・ハングを避ける）
  try {
    const app = nuxtApp.$firebaseApp as FirebaseApp | undefined
    const appName = app?.name
    const payloadUser = nuxtApp.payload?.vuefireUser as { uid?: string } | null | undefined
    if (appName && payloadUser) {
      const fromVueFire = await getCurrentUser(appName)
      if (fromVueFire?.uid) return { uid: fromVueFire.uid }
    }
  } catch (error) {
    useBakusokuLogger('auth').warn(`getCurrentUser failed (${side})`, error)
  }

  return null
}
