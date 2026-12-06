import { defineNuxtPlugin, useRuntimeConfig, useRouter } from 'nuxt/app'
import { isBakusokuDebugEnabled } from '../utils/is-debug-enabled'
import { useBakusokuDebugStore } from '../stores/debug'

/**
 * 開発時のみページ遷移をデバッグストアへ記録する。
 */
export default defineNuxtPlugin({
  name: 'bakusoku-debug-nav',
  /** ルート遷移後に遷移先を記録するフックを登録する。 */
  setup() {
    if (!isBakusokuDebugEnabled(useRuntimeConfig())) {
      return
    }

    const router = useRouter()
    const debugStore = useBakusokuDebugStore()

    router.afterEach((to) => {
      debugStore.recordNav({
        fullPath: to.fullPath,
        name: to.name != null ? String(to.name) : null,
        params: { ...to.params },
        query: { ...to.query },
      })
    })
  },
})
