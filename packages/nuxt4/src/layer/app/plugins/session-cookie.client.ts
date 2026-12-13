/**
 * セッション Cookie を更新する。
 * VueFire 標準の mint はトークン変化のたびに強制再取得するため、ここでは使わない。
 */
import { beforeAuthStateChanged, onIdTokenChanged } from 'firebase/auth'
import { createSessionCookieMinter } from '../../shared/utils/mint-session-cookie'

export default defineNuxtPlugin((nuxtApp) => {
  const auth = nuxtApp.$firebaseAuth
  if (!auth) return

  const mint = createSessionCookieMinter({
    postSession: async (token) => {
      const response = await $fetch.raw('/api/__session', {
        method: 'POST',
        body: { token },
        ignoreResponseError: true,
      })
      return response.status
    },
    onError: (error) => {
      console.error('セッション Cookie の更新に失敗しました:', error)
    },
  })

  beforeAuthStateChanged(
    auth,
    (user) => mint(user),
    () => { void mint(auth.currentUser) },
  )
  onIdTokenChanged(auth, (user) => {
    void mint(user)
  })
})
