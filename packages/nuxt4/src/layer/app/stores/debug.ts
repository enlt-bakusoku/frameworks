import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useBakusokuDateTimeStore } from './datetime'

/** HTTP リクエスト記録の上限 */
const MAX_HTTP_ENTRIES = 50
/** ページ遷移履歴の上限 */
const MAX_NAV_ENTRIES = 40
/** エラーログの上限 */
const MAX_ERROR_ENTRIES = 30
/** Firestore 操作ログの上限 */
const MAX_FIRESTORE_ENTRIES = 50
/** アプリログの上限 */
const MAX_LOG_ENTRIES = 100

export type DebugLogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface DebugLogEntry {
  id: string
  level: DebugLogLevel
  tag?: string
  message: string
  data?: unknown
  error?: string
  at: string
}

export interface DebugHttpEntry {
  id: string
  method: string
  url: string
  status: number | null
  durationMs: number
  requestBody?: unknown
  responseBody?: unknown
  requestHeaders?: Record<string, string>
  error?: string
  at: string
}

export interface DebugNavEntry {
  id: string
  fullPath: string
  name: string | null
  params: Record<string, unknown>
  query: Record<string, unknown>
  at: string
}

export interface DebugErrorEntry {
  id: string
  message: string
  stack?: string
  source?: string
  at: string
}

export interface DebugFirestoreEntry {
  id: string
  operation: string
  path: string
  detail?: string
  durationMs?: number
  error?: string
  at: string
}

/** 履歴に項目を追加し、件数の上限を超えた分を取り除く。 */
function pushCapped<T>(list: T[], entry: T, max: number): void {
  list.unshift(entry)
  if (list.length > max) {
    list.length = max
  }
}

/** デバッグ履歴の項目を識別する ID を作る。 */
function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * 開発時のデバッグ用ストア。
 * datetime オーバーライドに加え、HTTP / 遷移 / エラー / Firestore の記録を持つ。
 */
export const useBakusokuDebugStore = defineStore('bakusoku-debug', () => {
  const dateTime = useBakusokuDateTimeStore()

  const httpEntries = ref<DebugHttpEntry[]>([])
  const navEntries = ref<DebugNavEntry[]>([])
  const errorEntries = ref<DebugErrorEntry[]>([])
  const firestoreEntries = ref<DebugFirestoreEntry[]>([])
  const logEntries = ref<DebugLogEntry[]>([])

  const httpCount = computed(() => httpEntries.value.length)
  const lastHttpStatus = computed(() => httpEntries.value[0]?.status ?? null)

  /** デバッグで使用する時刻を設定する。 */
  const setNowOverride = (value: Date | null): void => {
    dateTime.setNowOverride(value)
  }

  /** デバッグ時刻の上書きを解除する。 */
  const clearOverride = (): void => {
    dateTime.clearOverride()
  }

  /** HTTP 通信の情報をデバッグ履歴に追加する。 */
  const recordHttp = (entry: Omit<DebugHttpEntry, 'id' | 'at'> & { at?: string }): void => {
    pushCapped(
      httpEntries.value,
      {
        ...entry,
        id: newId(),
        at: entry.at ?? new Date().toISOString(),
      },
      MAX_HTTP_ENTRIES,
    )
  }

  /** ページ遷移の情報をデバッグ履歴に追加する。 */
  const recordNav = (entry: Omit<DebugNavEntry, 'id' | 'at'> & { at?: string }): void => {
    pushCapped(
      navEntries.value,
      {
        ...entry,
        id: newId(),
        at: entry.at ?? new Date().toISOString(),
      },
      MAX_NAV_ENTRIES,
    )
  }

  /** 捕捉したエラーをデバッグ履歴に追加する。 */
  const recordError = (entry: Omit<DebugErrorEntry, 'id' | 'at'> & { at?: string }): void => {
    pushCapped(
      errorEntries.value,
      {
        ...entry,
        id: newId(),
        at: entry.at ?? new Date().toISOString(),
      },
      MAX_ERROR_ENTRIES,
    )
  }

  /** Firestore 操作の情報をデバッグ履歴に追加する。 */
  const recordFirestore = (
    entry: Omit<DebugFirestoreEntry, 'id' | 'at'> & { at?: string },
  ): void => {
    pushCapped(
      firestoreEntries.value,
      {
        ...entry,
        id: newId(),
        at: entry.at ?? new Date().toISOString(),
      },
      MAX_FIRESTORE_ENTRIES,
    )
  }

  /** ロガーの出力をデバッグ履歴に追加する。 */
  const recordLog = (
    entry: Omit<DebugLogEntry, 'id' | 'at'> & { at?: string },
  ): void => {
    pushCapped(
      logEntries.value,
      {
        ...entry,
        id: newId(),
        at: entry.at ?? new Date().toISOString(),
      },
      MAX_LOG_ENTRIES,
    )
  }

  /** HTTP 通信の履歴を消去する。 */
  const clearHttp = (): void => {
    httpEntries.value = []
  }

  /** ページ遷移の履歴を消去する。 */
  const clearNav = (): void => {
    navEntries.value = []
  }

  /** エラーの履歴を消去する。 */
  const clearErrors = (): void => {
    errorEntries.value = []
  }

  /** Firestore 操作の履歴を消去する。 */
  const clearFirestore = (): void => {
    firestoreEntries.value = []
  }

  /** ロガーの出力履歴を消去する。 */
  const clearLogs = (): void => {
    logEntries.value = []
  }

  /** ストアのデバッグ履歴をまとめて消去する。 */
  const clearAllLogs = (): void => {
    clearHttp()
    clearNav()
    clearErrors()
    clearFirestore()
    clearLogs()
  }

  return {
    httpEntries,
    navEntries,
    errorEntries,
    firestoreEntries,
    logEntries,
    httpCount,
    lastHttpStatus,
    setNowOverride,
    clearOverride,
    recordHttp,
    recordNav,
    recordError,
    recordFirestore,
    recordLog,
    clearHttp,
    clearNav,
    clearErrors,
    clearFirestore,
    clearLogs,
    clearAllLogs,
  }
})
