import type { AppOptions } from 'firebase-admin/app'
import { getAuth as getAdminAuth } from 'firebase-admin/auth'
import {
  defineEventHandler,
  deleteCookie,
  readBody,
  setCookie,
  setResponseStatus,
} from 'h3'
import { ensureAdminApp } from 'vuefire/server'
import {
  AUTH_COOKIE_MAX_AGE_MS,
  AUTH_COOKIE_NAME,
  isExpectedIdTokenVerifyError,
  isIdTokenTooOld,
  readSessionIdToken,
} from '../../shared/utils/session-mint'

type SessionCookieOptions = NonNullable<Parameters<typeof setCookie>[3]>

type VuefireRuntimeConfig = {
  public: {
    vuefire?: {
      config?: {
        projectId?: string
      }
    }
  }
  vuefire?: {
    admin?: {
      options?: Omit<AppOptions, 'credential'>
    }
    auth?: {
      sessionCookie?: boolean | SessionCookieOptions
    }
  }
}

/**
 * nuxt-vuefire と同じ Cookie 属性。sessionCookie がオブジェクトのときだけ上書きを足す
 */
function sessionCookieOptions(
  overrides: boolean | SessionCookieOptions | undefined,
): SessionCookieOptions {
  const base: SessionCookieOptions = {
    // Set-Cookie の Max-Age は秒、Firebase Admin の expiresIn はミリ秒。
    maxAge: AUTH_COOKIE_MAX_AGE_MS / 1000,
    secure: true,
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
  }
  if (typeof overrides !== 'object' || overrides === null) return base
  return { ...base, ...overrides }
}

export default defineEventHandler(async (event) => {
  const token = readSessionIdToken(await readBody(event))
  const runtimeConfig = useRuntimeConfig(event) as VuefireRuntimeConfig
  const cookieOptions = sessionCookieOptions(runtimeConfig.vuefire?.auth?.sessionCookie)

  if (!token) {
    deleteCookie(event, AUTH_COOKIE_NAME, cookieOptions)
    setResponseStatus(event, 204)
    return
  }

  const adminApp = ensureAdminApp(
    {
      projectId: runtimeConfig.public.vuefire?.config?.projectId,
      ...runtimeConfig.vuefire?.admin?.options,
    },
    'session-verification',
  )
  const adminAuth = getAdminAuth(adminApp)

  let issuedAtSeconds: number
  try {
    const verified = await adminAuth.verifyIdToken(token)
    issuedAtSeconds = verified.iat
  } catch (error) {
    // 既存のセッション Cookie は最大 5 日有効なため、ここでは消さない
    if (isExpectedIdTokenVerifyError(error)) {
      setResponseStatus(event, 401)
      return ''
    }
    throw error
  }

  if (isIdTokenTooOld(issuedAtSeconds, Date.now())) {
    setResponseStatus(event, 301)
    return ''
  }

  let sessionCookie: string
  try {
    sessionCookie = await adminAuth.createSessionCookie(token, {
      expiresIn: AUTH_COOKIE_MAX_AGE_MS,
    })
  } catch (error) {
    if (!isExpectedIdTokenVerifyError(error)) {
      console.error('セッション Cookie の発行に失敗しました', error)
    }
    setResponseStatus(event, 401)
    return ''
  }

  setCookie(event, AUTH_COOKIE_NAME, sessionCookie, cookieOptions)
  setResponseStatus(event, 201)
  return ''
})
