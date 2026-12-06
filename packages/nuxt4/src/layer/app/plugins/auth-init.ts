import { watch } from 'vue'
import { useCurrentUser } from 'vuefire'
import type { Auth } from 'firebase/auth'
import type { Pinia } from 'pinia'
import { defineNuxtPlugin, useNuxtApp } from 'nuxt/app'
import { resolveAuthUser } from '../utils/resolve-auth-user'

/**
 * Firebase Auth と useBakusokuAuthStore プロフィールの同期。
 *
 * - 初回（SSR / Client）: resolveAuthUser → setupAuthentication
 * - Client: useCurrentUser の変化を watch して追従
 *
 * middleware はストアを読むだけ（書き込みはここに集約）。
 */
export default defineNuxtPlugin({
  name: 'bakusoku-auth-init',
  dependsOn: ['pinia'],
  enforce: 'post',
  /** 初回の認証状態をストアに反映し、ブラウザーではその後の変更も同期する。 */
  async setup() {
    const nuxtApp = useNuxtApp()
    const auth = useBakusokuAuthStore(nuxtApp.$pinia as Pinia)
    const firebaseAuth = nuxtApp.$firebaseAuth as Auth | undefined

    const firebaseUser = await resolveAuthUser(nuxtApp, firebaseAuth)
    await auth.setupAuthentication(firebaseUser)

    if (!import.meta.client) return

    const currentUser = useCurrentUser()
    watch(currentUser, async nextUser => {
      await auth.setupAuthentication(nextUser ? { uid: nextUser.uid } : null)
    })
  },
})
