import { isBakusokuDebugEnabled } from './is-debug-enabled'
import { useBakusokuDebugStore } from '../stores/debug'

/**
 * Firestore 操作をデバッグストアへ記録しつつ実行する（開発時のみ）。
 */
export async function withFirestoreDebug<T>(
  operation: string,
  path: string,
  fn: () => Promise<T>,
  detailFromResult?: (result: T) => string | undefined,
): Promise<T> {
  if (!isBakusokuDebugEnabled()) {
    return fn()
  }

  const debugStore = useBakusokuDebugStore()
  const started = Date.now()
  try {
    const result = await fn()
    debugStore.recordFirestore({
      operation,
      path,
      durationMs: Date.now() - started,
      detail: detailFromResult?.(result),
    })
    return result
  }
  catch (error) {
    debugStore.recordFirestore({
      operation,
      path,
      durationMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
