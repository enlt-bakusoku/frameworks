import { useRuntimeConfig } from 'nuxt/app'

/**
 * デバッグ UI / 記録が有効かどうか。
 * 開発ビルドかつ `runtimeConfig.public.enableDebug !== false` のときのみ true。
 */
export function isBakusokuDebugEnabled(
  config?: { public?: { enableDebug?: boolean } },
): boolean {
  const enableDebug
    = config?.public?.enableDebug ?? useRuntimeConfig().public.enableDebug
  return import.meta.dev && enableDebug !== false
}
