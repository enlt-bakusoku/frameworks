import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from 'nuxt/app'
import type { Pinia } from 'pinia'

/**
 * authenticated — 未認証なら /login
 *
 * Auth ↔ プロフィール同期は bakusoku-auth-init プラグインが担当。
 * ここではストアの結果だけを見る。
 */
export default defineNuxtRouteMiddleware(to => {
  const auth = useBakusokuAuthStore(useNuxtApp().$pinia as Pinia)

  const profile = auth.user
  if (!profile || profile.disabled === true || profile.deletionPending === true) {
    return navigateTo({
      path: '/login',
      ...(profile ? {} : { query: { redirect: to.fullPath } }),
    })
  }
})
