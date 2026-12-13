import { describe, expect, it, vi } from 'vitest'
import { createSessionCookieMinter } from './mint-session-cookie'
import { ID_TOKEN_MAX_AGE_SECONDS } from './session-mint'

const NOW = 1_700_000_000

function tokenIssuedAt(iat: number, exp = iat + 3600): string {
  const payload = Buffer.from(JSON.stringify({ iat, exp })).toString('base64url')
  return `header.${payload}.sig`
}

function userWith(tokens: { current: string; refreshed?: string }, onForce?: () => Promise<void>) {
  let current = tokens.current
  return {
    getIdToken: vi.fn(async (forceRefresh?: boolean) => {
      if (forceRefresh) {
        await onForce?.()
        current = tokens.refreshed ?? current
        return current
      }
      return current
    }),
  }
}

describe('createSessionCookieMinter', () => {
  it('発行から5分以内のトークンは取り直さず、同じトークンは再送しない', async () => {
    const current = tokenIssuedAt(NOW - 60)
    const user = userWith({ current })
    const postSession = vi.fn(async () => 201)
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
    })

    await mint(user)
    await mint(user)

    expect(user.getIdToken).toHaveBeenCalledTimes(2)
    expect(user.getIdToken).toHaveBeenNthCalledWith(1, false)
    expect(user.getIdToken).toHaveBeenNthCalledWith(2, false)
    expect(postSession).toHaveBeenCalledTimes(1)
    expect(postSession).toHaveBeenCalledWith(current)
  })

  it('発行から5分を過ぎたトークンだけ取り直して、その値を送る', async () => {
    const current = tokenIssuedAt(NOW - ID_TOKEN_MAX_AGE_SECONDS - 1)
    const refreshed = tokenIssuedAt(NOW)
    const user = userWith({ current, refreshed })
    const postSession = vi.fn(async () => 201)
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
    })

    await mint(user)

    expect(user.getIdToken).toHaveBeenNthCalledWith(1, false)
    expect(user.getIdToken).toHaveBeenNthCalledWith(2, true)
    expect(postSession).toHaveBeenCalledTimes(1)
    expect(postSession).toHaveBeenCalledWith(refreshed)
  })

  it('取り直しの通知から再入しても、もう一度は送らない', async () => {
    const current = tokenIssuedAt(NOW - ID_TOKEN_MAX_AGE_SECONDS - 1)
    const refreshed = tokenIssuedAt(NOW)
    const postSession = vi.fn(async () => 201)
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
    })
    const user = userWith({ current, refreshed }, (): Promise<void> => mint(user))

    await mint(user)
    await mint(user)

    expect(postSession).toHaveBeenCalledTimes(1)
    expect(user.getIdToken.mock.calls.filter((call) => call[0] === true)).toHaveLength(1)
  })

  it('exp を過ぎたトークンは発行からの経過に関係なく取り直す', async () => {
    const current = tokenIssuedAt(NOW - 60, NOW - 1)
    const refreshed = tokenIssuedAt(NOW, NOW + 3600)
    const user = userWith({ current, refreshed })
    const postSession = vi.fn(async () => 201)
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
    })

    await mint(user)

    expect(postSession).toHaveBeenCalledWith(refreshed)
    expect(user.getIdToken).toHaveBeenCalledWith(true)
  })

  it.each([401, 301])('サーバが %i を返し続けても一度だけ取り直す', async (status) => {
    const current = tokenIssuedAt(NOW)
    const refreshed = tokenIssuedAt(NOW + 1)
    const user = userWith({ current, refreshed })
    const postSession = vi.fn(async () => status)
    const mint = createSessionCookieMinter({ postSession, now: () => NOW })

    await mint(user)

    expect(postSession).toHaveBeenCalledTimes(2)
    expect(postSession).toHaveBeenNthCalledWith(1, current)
    expect(postSession).toHaveBeenNthCalledWith(2, refreshed)
    expect(user.getIdToken.mock.calls.filter(([force]) => force)).toHaveLength(1)
  })

  it('Cookie の発行中にログアウトしても、発行が終わった後に Cookie を削除する', async () => {
    const token = tokenIssuedAt(NOW)
    const response = Promise.withResolvers<number>()
    const started = Promise.withResolvers<void>()
    const postSession = vi.fn<(token?: string) => Promise<number>>()
      .mockImplementationOnce(() => {
        started.resolve()
        return response.promise
      })
      .mockResolvedValueOnce(204)
    const mint = createSessionCookieMinter({ postSession, now: () => NOW })

    const login = mint(userWith({ current: token }))
    await started.promise
    const logout = mint(null)
    expect(postSession).toHaveBeenCalledTimes(1)
    response.resolve(201)
    await Promise.all([login, logout])

    expect(postSession.mock.calls).toEqual([[token], [undefined]])
  })

  it('502 では例外にせず、次の更新で送り直す', async () => {
    const first = tokenIssuedAt(NOW)
    const postSession = vi
      .fn<() => Promise<number>>()
      .mockResolvedValueOnce(502)
      .mockResolvedValueOnce(201)
    const onError = vi.fn()
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
      onError,
    })

    await mint(userWith({ current: first }))
    await mint(userWith({ current: first }))

    expect(onError).not.toHaveBeenCalled()
    expect(postSession).toHaveBeenNthCalledWith(1, first)
    expect(postSession).toHaveBeenNthCalledWith(2, first)
  })

  it('通信失敗は例外にせず、次の更新で送り直す', async () => {
    const token = tokenIssuedAt(NOW)
    const postSession = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(201)
    const onError = vi.fn()
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
      onError,
    })
    const user = userWith({ current: token })

    await expect(mint(user)).resolves.toBeUndefined()
    await mint(user)

    expect(onError).toHaveBeenCalledTimes(1)
    expect(postSession).toHaveBeenCalledTimes(2)
  })

  it('ログアウトではトークンなしで Cookie を消す', async () => {
    const postSession = vi.fn(async () => 204)
    const mint = createSessionCookieMinter({
      postSession,
      now: () => NOW,
    })

    await mint(null)

    expect(postSession).toHaveBeenCalledWith(undefined)
  })
})
