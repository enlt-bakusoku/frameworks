/**
 * VueFire のセッション Cookie 発行（POST /api/__session）で共有する判定。
 * ID トークンの期限切れはクライアントの再取得で解消する想定内の状態であり、
 * サーバー例外や Sentry の障害としては扱わない。
 */

/** createSessionCookie の expiresIn（ミリ秒）。nuxt-vuefire と同じ 5 日 */
export const AUTH_COOKIE_MAX_AGE_MS = 60 * 60 * 24 * 5 * 1000

/**
 * 発行からこの秒数を超えた ID トークンでは Cookie を作らない。
 * nuxt-vuefire の ID_TOKEN_MAX_AGE と同じ。
 */
export const ID_TOKEN_MAX_AGE_SECONDS = 5 * 60

export const AUTH_COOKIE_NAME = '__session'

/**
 * verifyIdToken が投げる、クライアント側の資格情報の問題。
 * 署名不正（auth/argument-error）は設定ミスの可能性があるため含めない。
 */
const EXPECTED_ID_TOKEN_VERIFY_CODES = new Set([
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
])

/**
 * FirebaseAuthError の code を取り出す
 */
export function firebaseErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null
  }
  const code = error.code
  return typeof code === 'string' ? code : null
}

/**
 * 期限切れ・失効など、401 で返してよい検証失敗か
 */
export function isExpectedIdTokenVerifyError(error: unknown): boolean {
  const code = firebaseErrorCode(error)
  return code !== null && EXPECTED_ID_TOKEN_VERIFY_CODES.has(code)
}

/**
 * 発行時刻が古すぎてセッション Cookie にしてはいけないか
 * @param issuedAtSeconds - ID トークンの iat（秒）
 * @param nowMs - 現在時刻（ミリ秒）
 */
export function isIdTokenTooOld(issuedAtSeconds: number, nowMs: number): boolean {
  return nowMs / 1000 - issuedAtSeconds > ID_TOKEN_MAX_AGE_SECONDS
}

/**
 * POST /api/__session の body から ID トークンを読む。空文字は未ログイン（Cookie 削除）
 */
export function readSessionIdToken(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('token' in body)) {
    return null
  }
  const token = (body as { token: unknown }).token
  return typeof token === 'string' && token.length > 0 ? token : null
}

/**
 * JWT の iat または exp（秒）を読む。署名は検証しない。読めないトークンは null
 */
export function readJwtTimestamp(token: string, claim: 'iat' | 'exp'): number | null {
  const segment = token.split('.')[1]
  if (!segment) return null

  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    const padLength = (4 - (padded.length % 4)) % 4
    const binary = atob(padded + '='.repeat(padLength))
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Partial<Record<typeof claim, unknown>>
    const value = payload[claim]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

/**
 * クライアント時計で ID トークンが期限切れか。exp を読めない場合は false（サーバーに判定を任せる）
 */
export function isJwtExpired(token: string, nowMs: number): boolean {
  const exp = readJwtTimestamp(token, 'exp')
  if (exp === null) return false
  return nowMs / 1000 >= exp
}
