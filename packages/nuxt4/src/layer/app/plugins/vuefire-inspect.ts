import { defineNuxtPlugin, useRuntimeConfig } from 'nuxt/app'
import { isBakusokuDebugEnabled } from '../utils/is-debug-enabled'
import { inspectNuxtVuefirePipeline } from '../utils/inspect-nuxt-vuefire'

/**
 * nuxt-vuefire の到達状況をコンソールに出す（開発時のみ・画面表示なし）
 */
export default defineNuxtPlugin({
  name: 'bakusoku-vuefire-inspect',
  enforce: 'post',
  /** VueFire の初期化状態をデバッグログに出力する。 */
  setup() {
    if (!isBakusokuDebugEnabled(useRuntimeConfig())) return

    const snapshot = inspectNuxtVuefirePipeline()
    useBakusokuLogger('vuefire').debug('pipeline', snapshot)
  },
})
