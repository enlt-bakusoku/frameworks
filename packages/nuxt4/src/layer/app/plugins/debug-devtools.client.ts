import { defineNuxtPlugin, useRuntimeConfig } from 'nuxt/app'
import type { Pinia } from 'pinia'
import { createBakusokuDebugBridge } from '../utils/debug-bridge'
import { isBakusokuDebugEnabled } from '../utils/is-debug-enabled'

/**
 * 開発時のみ、操作中アプリのデバッグ状態を DevTools タブへ渡す。
 */
export default defineNuxtPlugin({
  name: 'bakusoku-debug-devtools',
  dependsOn: ['pinia'],
  /** DevTools が参照するデバッグブリッジを Nuxt に登録する。 */
  setup(nuxtApp) {
    if (!isBakusokuDebugEnabled(useRuntimeConfig())) {
      return
    }

    const bridge = createBakusokuDebugBridge(nuxtApp.$pinia as Pinia)
    nuxtApp.provide('bakusokuDebug', bridge)
    void bridge.refreshToken()
  },
})
