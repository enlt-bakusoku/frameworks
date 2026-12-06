import { onMounted, onUnmounted, watch } from 'vue'

/** 自動更新を続ける必要がある実行状態か判定する。 */
export function isExecutionActive(status?: string) {
  return status === 'pending' || status === 'accepted' || status === 'running' || status === 'retrying'
}

/** 表示中のページで進行中の実行を定期取得し、手動更新と競合する古い結果を破棄する。 */
export function useExecutionRefresh(
  enabled: boolean,
  hasActiveExecutions: () => boolean,
  read: (background: boolean, isCurrent: () => boolean) => Promise<void>,
) {
  let mounted = false
  let inFlight = false
  let requestId = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  /** 予約済みの更新を取り消し、必要なら次回の読み取りを予約する。 */
  function schedule() {
    clearTimeout(timer)
    if (mounted && !inFlight && !document.hidden && hasActiveExecutions()) {
      timer = setTimeout(() => void reload(true), 3000)
    }
  }

  /** 最新のリクエストだけが表示を更新できるようにする。 */
  async function reload(background = false) {
    if (!mounted || (background && (inFlight || document.hidden))) return
    const id = ++requestId
    const isCurrent = () => mounted && id === requestId
    inFlight = true
    schedule()
    try {
      await read(background, isCurrent)
    } finally {
      if (isCurrent()) {
        inFlight = false
        schedule()
      }
    }
  }

  /** タブに戻ったら、次の更新時刻を待たずに最新の状態を取得する。 */
  function onVisibilityChange() {
    if (document.hidden) schedule()
    else void reload(true)
  }

  if (enabled) {
    watch(hasActiveExecutions, schedule)
    onMounted(() => {
      mounted = true
      document.addEventListener('visibilitychange', onVisibilityChange)
      void reload()
    })
    onUnmounted(() => {
      mounted = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    })
  }

  // Vue のクリックイベントを自動更新フラグとして受け取らない。
  return () => reload()
}
