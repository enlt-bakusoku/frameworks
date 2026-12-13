import { watch } from 'vue'
import { useRoute, useRuntimeConfig } from 'nuxt/app'
import type { Pinia } from 'pinia'
import { useFirebaseAuth } from 'vuefire'
import type {
  DebugErrorEntry,
  DebugFirestoreEntry,
  DebugHttpEntry,
  DebugLogEntry,
  DebugNavEntry,
} from '../stores/debug'
import { useBakusokuDebugStore } from '../stores/debug'
import { useBakusokuAuthStore } from '../stores/auth'
import { useBakusokuDateTimeStore } from '../stores/datetime'

export interface BakusokuDebugSnapshot {
  now: string
  nowOverridden: boolean
  nodeEnv: string
  appEnv: string
  firebaseProjectId: string
  firebaseAuthDomain: string
  emulators: string
  publicConfig: { key: string; value: string }[]
  auth: {
    isAuthenticated: boolean
    uid: string
    email: string
    role: string
  }
  token: {
    expiry: string
    provider: string
  }
  route: {
    fullPath: string
    name: string | null
  }
  http: DebugHttpEntry[]
  nav: DebugNavEntry[]
  firestore: DebugFirestoreEntry[]
  errors: DebugErrorEntry[]
  logs: DebugLogEntry[]
}

export interface BakusokuDebugBridge {
  getSnapshot: () => BakusokuDebugSnapshot
  subscribe: (listener: () => void) => () => void
  clearAllLogs: () => void
  clearHttp: () => void
  clearNav: () => void
  clearFirestore: () => void
  clearErrors: () => void
  clearLogs: () => void
  setOffsetHours: (hours: number) => void
  setOffsetDays: (days: number) => void
  shiftNow: (ms: number) => void
  setNow: (iso: string) => void
  resetNow: () => void
  refreshToken: () => Promise<void>
}

/** デバッグ情報をフレーム間で扱えるプレーンなデータに変換する。 */
function toPlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** 設定値をデバッグ画面の表示用に整形する。 */
function formatConfigValue(value: unknown): string {
  if (value == null || typeof value !== 'object') {
    return String(value)
  }
  try {
    return JSON.stringify(value)
  }
  catch {
    return '[object]'
  }
}

/**
 * 操作中アプリのデバッグ状態を DevTools iframe から読むための橋。
 * ストアはホスト側の Pinia に残し、スナップショットだけを渡す。
 */
export function createBakusokuDebugBridge(pinia: Pinia): BakusokuDebugBridge {
  const route = useRoute()
  const runtimeConfig = useRuntimeConfig()
  const debugStore = useBakusokuDebugStore(pinia)
  const authStore = useBakusokuAuthStore(pinia)
  const dateTimeStore = useBakusokuDateTimeStore(pinia)
  const firebaseAuth = import.meta.client ? useFirebaseAuth() : null

  const listeners = new Set<() => void>()
  let tokenExpiry = '-'
  let tokenProvider = ''

  const publicVuefire = (runtimeConfig.public.vuefire ?? {}) as {
    config?: Record<string, string>
    emulators?: Record<string, { host?: string; port?: number }>
  }

  /** デバッグ情報の更新を購読者に通知する。 */
  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener()
      }
      catch {
        listeners.delete(listener)
      }
    }
  }

  /** ログ、認証状態、設定などの現在のデバッグ情報をまとめる。 */
  function getSnapshot(): BakusokuDebugSnapshot {
    const emulators = publicVuefire.emulators
    const emulatorText = emulators && Object.keys(emulators).length
      ? Object.entries(emulators)
          .map(([name, value]) => `${name}=${value?.host}:${value?.port}`)
          .join(', ')
      : 'なし'

    const pub = runtimeConfig.public as Record<string, unknown>
    const publicConfig = Object.keys(pub)
      .sort()
      .map(key => ({ key, value: formatConfigValue(pub[key]) }))

    return {
      now: dateTimeStore.effectiveNow.toISOString(),
      nowOverridden: dateTimeStore.nowOverride != null,
      nodeEnv: process.env.NODE_ENV || '',
      appEnv: String(runtimeConfig.public.appEnv ?? ''),
      firebaseProjectId: publicVuefire.config?.projectId ?? '',
      firebaseAuthDomain: publicVuefire.config?.authDomain ?? '',
      emulators: emulatorText,
      publicConfig,
      auth: {
        isAuthenticated: authStore.isAuthenticated,
        uid: authStore.user?.uid ?? '',
        email: authStore.user?.email ?? '',
        role: authStore.user?.role ?? '',
      },
      token: {
        expiry: tokenExpiry,
        provider: tokenProvider,
      },
      route: {
        fullPath: route.fullPath,
        name: route.name != null ? String(route.name) : null,
      },
      http: toPlain(debugStore.httpEntries),
      nav: toPlain(debugStore.navEntries),
      firestore: toPlain(debugStore.firestoreEntries),
      errors: toPlain(debugStore.errorEntries),
      logs: toPlain(debugStore.logEntries),
    }
  }

  watch(
    () => [
      debugStore.httpEntries[0]?.id,
      debugStore.httpEntries.length,
      debugStore.navEntries[0]?.id,
      debugStore.navEntries.length,
      debugStore.firestoreEntries[0]?.id,
      debugStore.firestoreEntries.length,
      debugStore.errorEntries[0]?.id,
      debugStore.errorEntries.length,
      debugStore.logEntries[0]?.id,
      debugStore.logEntries.length,
      authStore.user?.uid ?? '',
      route.fullPath,
      dateTimeStore.nowOverride?.toISOString() ?? '',
    ],
    () => notify(),
  )

  /** 現在のデバッグ時刻を複製してから変更し、ストアに設定する。 */
  function shiftNow(update: (date: Date) => void): void {
    const next = new Date(dateTimeStore.effectiveNow)
    update(next)
    debugStore.setNowOverride(next)
  }

  return {
    getSnapshot,
    /** デバッグ情報の変更通知を購読し、購読を解除する関数を返す。 */
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** すべてのデバッグ履歴を消去する。 */
    clearAllLogs() {
      debugStore.clearAllLogs()
    },
    /** HTTP 通信のデバッグ履歴を消去する。 */
    clearHttp() {
      debugStore.clearHttp()
    },
    /** ページ遷移のデバッグ履歴を消去する。 */
    clearNav() {
      debugStore.clearNav()
    },
    /** Firestore 操作のデバッグ履歴を消去する。 */
    clearFirestore() {
      debugStore.clearFirestore()
    },
    /** エラー履歴を消去し、購読者に通知する。 */
    clearErrors() {
      debugStore.clearErrors()
      notify()
    },
    /** ロガーの出力履歴を消去し、購読者に通知する。 */
    clearLogs() {
      debugStore.clearLogs()
      notify()
    },
    /** 現在のデバッグ時刻を指定された時間数だけずらす。 */
    setOffsetHours(hours) {
      shiftNow(date => date.setHours(date.getHours() + hours))
    },
    /** 現在のデバッグ日付を指定された日数だけずらす。 */
    setOffsetDays(days) {
      shiftNow(date => date.setDate(date.getDate() + days))
    },
    /** 現在のデバッグ時刻を指定されたミリ秒だけずらす。 */
    shiftNow(ms) {
      const next = new Date(dateTimeStore.effectiveNow.getTime() + ms)
      debugStore.setNowOverride(next)
    },
    /** 有効な日時文字列をデバッグ時刻として設定する。 */
    setNow(iso) {
      const next = new Date(iso)
      if (Number.isNaN(next.getTime())) {
        return
      }
      debugStore.setNowOverride(next)
    },
    /** デバッグ時刻の上書きを解除する。 */
    resetNow() {
      debugStore.clearOverride()
    },
    /** ブラウザーの認証トークンの有効期限と認証プロバイダーを取得する。 */
    async refreshToken() {
      if (!import.meta.client) {
        tokenExpiry = 'client のみ'
        tokenProvider = ''
        notify()
        return
      }

      try {
        const current = firebaseAuth?.currentUser
        if (!current) {
          tokenExpiry = '未ログイン'
          tokenProvider = ''
          notify()
          return
        }
        const result = await current.getIdTokenResult()
        tokenExpiry = new Date(result.expirationTime).toLocaleString('ja-JP')
        tokenProvider = result.signInProvider ?? ''
      }
      catch (error) {
        tokenExpiry = error instanceof Error ? error.message : '取得失敗'
        tokenProvider = ''
      }
      notify()
    },
  }
}
