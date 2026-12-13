import { isIdTokenTooOld, isJwtExpired, readJwtTimestamp } from './session-mint'

/** セッション発行に必要な ID トークン取得 */
export interface SessionIdTokenUser {
  getIdToken(forceRefresh?: boolean): Promise<string>
}

interface SessionCookieMinterOptions {
  postSession: (token: string | undefined) => Promise<number>
  /** 秒。テストから現在時刻を渡す */
  now?: () => number
  onError?: (error: unknown) => void
}

/**
 * セッション Cookie を更新する。
 * onIdTokenChanged のたびに getIdToken(true) すると、更新が次の更新を呼び、
 * 認証クォータと POST /api/__session の 502/503 になる。発行から 5 分を過ぎたときだけ取り直す。
 */
export function createSessionCookieMinter(options: SessionCookieMinterOptions) {
  const now = options.now ?? (() => Date.now() / 1000)
  let activeUser: SessionIdTokenUser | null | undefined
  let pending = Promise.resolve()
  let lastSentToken: string | undefined
  let hasSent = false

  return function mintSessionCookie(user: SessionIdTokenUser | null): Promise<void> {
    // getIdToken の通知から再入したときは、進行中の処理を待たない。
    if (user === activeUser) return Promise.resolve()

    // ログアウトなど、別の認証状態の変更は Cookie 更新の後に実行する。
    pending = pending.then(async () => {
      activeUser = user
      try {
        await mintOnce(user)
      } catch (error) {
        options.onError?.(error)
      } finally {
        activeUser = undefined
      }
    })
    return pending
  }

  async function mintOnce(user: SessionIdTokenUser | null): Promise<void> {
    let token = await user?.getIdToken(false)
    if (hasSent && token === lastSentToken) return

    let forced = false
    if (user && token) {
      const nowMs = now() * 1000
      const issuedAt = readJwtTimestamp(token, 'iat')
      if ((issuedAt !== null && isIdTokenTooOld(issuedAt, nowMs)) || isJwtExpired(token, nowMs)) {
        token = await user.getIdToken(true)
        forced = true
      }
    }

    if (hasSent && token === lastSentToken) return
    let status = await options.postSession(token)
    if ((status === 301 || status === 401) && user && !forced) {
      token = await user.getIdToken(true)
      if (hasSent && token === lastSentToken) return
      status = await options.postSession(token)
    }

    if (status === 201 || status === 204) {
      lastSentToken = token
      hasSent = true
    }
  }
}
