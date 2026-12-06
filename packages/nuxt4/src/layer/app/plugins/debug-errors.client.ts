import { defineNuxtPlugin, useRuntimeConfig } from 'nuxt/app'
import { isBakusokuDebugEnabled } from '../utils/is-debug-enabled'
import { useBakusokuDebugStore } from '../stores/debug'

/** 捕捉した例外から表示可能なメッセージを取り出す。 */
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === 'string') {
    return error
  }
  try {
    return JSON.stringify(error)
  }
  catch {
    return String(error)
  }
}

/** 捕捉した例外にスタックトレースがあれば取り出す。 */
function toErrorStack(error: unknown): string | undefined {
  if (error instanceof Error && error.stack) {
    return error.stack
  }
  if (error && typeof error === 'object' && 'stack' in error) {
    const stack = (error as { stack?: unknown }).stack
    return typeof stack === 'string' ? stack : undefined
  }
  return undefined
}

/**
 * 開発時のみ Vue / グローバルエラーをデバッグストアへ記録する。
 */
export default defineNuxtPlugin({
  name: 'bakusoku-debug-errors',
  /** ブラウザーと Nuxt で発生した未処理のエラーを収集する。 */
  setup(nuxtApp) {
    if (!isBakusokuDebugEnabled(useRuntimeConfig())) {
      return
    }

    const previousErrorHandler = nuxtApp.vueApp.config.errorHandler
    nuxtApp.vueApp.config.errorHandler = (error, instance, info) => {
      const debugStore = useBakusokuDebugStore()
      debugStore.recordError({
        message: toErrorMessage(error),
        stack: toErrorStack(error),
        source: info ? `vue:${info}` : 'vue',
      })
      console.error('[bakusoku-debug]', error)
      if (typeof previousErrorHandler === 'function') {
        previousErrorHandler(error, instance, info)
      }
    }

    nuxtApp.hook('app:error', (error) => {
      const debugStore = useBakusokuDebugStore()
      debugStore.recordError({
        message: toErrorMessage(error),
        stack: toErrorStack(error),
        source: 'nuxt:app:error',
      })
    })

    if (import.meta.client) {
      window.addEventListener('unhandledrejection', (event) => {
        const debugStore = useBakusokuDebugStore()
        debugStore.recordError({
          message: toErrorMessage(event.reason),
          stack: toErrorStack(event.reason),
          source: 'unhandledrejection',
        })
      })
    }
  },
})
