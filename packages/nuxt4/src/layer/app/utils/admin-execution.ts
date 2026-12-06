export type AdminExecutionRow = {
  id: string
  name: string
  status: string
  source: string
  actorUid: string
  scheduleTime?: string
  startedAt: string
  endedAt: string
  attempts: number
  error: string
  message: string
  direction?: '' | 'up' | 'down'
}

const statusLabels: Record<string, string> = {
  pending: '投入待ち',
  accepted: '受付済み',
  running: '実行中',
  retrying: '再試行待ち',
  succeeded: '完了',
  failed: '失敗',
  cancelled: '取消',
  unknown: '結果不明',
}

/** 実行状態を表示用のラベルに変換する。 */
export function statusLabel(status: string) {
  return statusLabels[status] || status || '不明'
}

/** ステータス値に応じた表示色を返す。 */
export function statusColor(status: string) {
  if (status === 'succeeded') return 'success'
  if (status === 'failed' || status === 'unknown') return 'error'
  if (status === 'running') return 'primary'
  if (status === 'accepted') return 'info'
  if (status === 'pending' || status === 'retrying') return 'warning'
  return 'neutral'
}

/** 日時を画面表示用の文字列に変換する。 */
export function formatTime(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
}
