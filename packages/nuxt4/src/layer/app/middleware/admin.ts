import { defineNuxtRouteMiddleware, navigateTo } from 'nuxt/app'

/**
 * admin — admin 以外は /
 *
 * プロフィール同期は bakusoku-auth-init プラグインが担当。
 */
export default defineNuxtRouteMiddleware(() => {
  const auth = useBakusokuAuthStore()
  const profile = auth.user

  if (!profile || profile.role !== 'admin' || profile.disabled === true || profile.deletionPending === true) {
    return navigateTo({ path: '/' })
  }
})
