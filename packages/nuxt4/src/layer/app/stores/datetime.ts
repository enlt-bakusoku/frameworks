import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/**
 * アプリ全体の「現在時刻」。
 * 通常は実時刻。デバッグ時は useBakusokuDebugStore 経由でオーバーライドされる。
 */
export const useBakusokuDateTimeStore = defineStore('bakusoku-datetime', () => {
  // 現在時刻オーバーライド
  const nowOverride = ref<Date | null>(null)

  /**
   * 現在時刻
   * @returns 現在時刻
   */
  const effectiveNow = computed(() => nowOverride.value ?? new Date())

  /**
   * 現在時刻オーバーライドを設定
   * @param value 現在時刻オーバーライド
   */
  const setNowOverride = (value: Date | null): void => {
    nowOverride.value = value
  }

  /**
   * 現在時刻オーバーライドをクリア
   */
  const clearOverride = (): void => {
    nowOverride.value = null
  }

  return {
    // 外部からの直接代入を防ぐ（setNowOverride / clearOverride 経由のみ）
    // readonly() は SSR hydrate で警告になるため computed にする
    nowOverride: computed(() => nowOverride.value),
    effectiveNow,
    setNowOverride,
    clearOverride,
  }
})
