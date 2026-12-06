/** 日時を画面表示用の文字列に変換する。 */
export function formatDebugTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ja-JP')
  }
  catch {
    return iso
  }
}

/** デバッグ値を画面で読める文字列に変換する。 */
export function stringifyDebugValue(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  }
  catch {
    return String(value)
  }
}
