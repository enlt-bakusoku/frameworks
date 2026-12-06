import type { Auth } from 'firebase/auth'
import type { FirebaseApp } from 'firebase/app'
import { getCookie } from 'h3'
import {
  DECODED_ID_TOKEN_SYMBOL,
  UserSymbol,
} from 'nuxt-vuefire/runtime/constants.js'
import { useNuxtApp, useRuntimeConfig, useRequestEvent } from 'nuxt/app'

export type VuefireStepStatus = 'ok' | 'skip' | 'fail' | 'unknown'

export interface VuefirePipelineStep {
  id: string
  plugin: string
  status: VuefireStepStatus
  detail: string
}

export interface VuefirePipelineSnapshot {
  side: 'server' | 'client'
  steps: VuefirePipelineStep[]
  summary: {
    ok: number
    fail: number
    skip: number
    unknown: number
  }
  raw: Record<string, unknown>
}

/**
 * nuxt-vuefire のプラグイン連鎖がどこまで進んだかを検査する（デバッグ用）
 *
 * SSR 想定の実行順（概略）:
 * 1. admin/plugin.server
 * 2. auth/plugin-user-token.server（__session → decodedToken）
 * 3. app/plugin.server（$firebaseApp）
 * 4. auth/plugin.server（$firebaseAuth）
 * 5. emulators/*.plugin
 * 6. auth/plugin-authenticate-user.server（customToken / vuefireUser）
 */
export function inspectNuxtVuefirePipeline(): VuefirePipelineSnapshot {
  const side = import.meta.server ? 'server' : 'client'
  const nuxtApp = useNuxtApp()
  const runtimeConfig = useRuntimeConfig()
  const publicVuefire = (runtimeConfig.public.vuefire ?? {}) as {
    config?: Record<string, string>
    emulators?: Record<string, { host?: string; port?: number }>
    auth?: { enabled?: boolean; sessionCookie?: boolean | object }
  }
  const privateVuefire = (runtimeConfig.vuefire ?? {}) as {
    admin?: unknown
    auth?: { enabled?: boolean; sessionCookie?: boolean | object }
  }

  const firebaseAdminApp = nuxtApp.$firebaseAdminApp as FirebaseApp | undefined
  const firebaseApp = nuxtApp.$firebaseApp as FirebaseApp | undefined
  const firebaseAuth = nuxtApp.$firebaseAuth as Auth | undefined

  const decodedToken = (nuxtApp as unknown as Record<PropertyKey, unknown>)[
    DECODED_ID_TOKEN_SYMBOL
  ] as { uid?: string; email?: string } | null | undefined

  const userFromSymbol = (nuxtApp as unknown as Record<PropertyKey, unknown>)[UserSymbol] as
    | { uid?: string }
    | null
    | undefined

  const payloadUser = (nuxtApp.payload?.vuefireUser as { uid?: string } | null | undefined) ?? null

  let sessionCookiePresent: boolean | null = null
  if (import.meta.server) {
    try {
      const event = useRequestEvent()
      sessionCookiePresent = event ? Boolean(getCookie(event, '__session')) : null
    } catch {
      sessionCookiePresent = null
    }
  }

  const authEnabled =
    publicVuefire.auth?.enabled ?? privateVuefire.auth?.enabled ?? true
  const sessionCookieEnabled = Boolean(
    publicVuefire.auth?.sessionCookie ?? privateVuefire.auth?.sessionCookie,
  )
  const emulators = publicVuefire.emulators ?? null
  const config = publicVuefire.config ?? null

  const steps: VuefirePipelineStep[] = []

  // 0. module config
  steps.push({
    id: 'module-config',
    plugin: 'nuxt-vuefire (module options → runtimeConfig)',
    status: config?.projectId ? 'ok' : 'fail',
    detail: config
      ? `projectId=${config.projectId}, authDomain=${config.authDomain ?? '?'}`
      : 'public.vuefire.config が無い',
  })

  steps.push({
    id: 'auth-enabled',
    plugin: 'vuefire.auth.enabled',
    status: authEnabled ? 'ok' : 'skip',
    detail: `enabled=${authEnabled}`,
  })

  steps.push({
    id: 'session-cookie-option',
    plugin: 'vuefire.auth.sessionCookie',
    status: sessionCookieEnabled ? 'ok' : 'skip',
    detail: `sessionCookie=${sessionCookieEnabled}`,
  })

  // 1. admin
  steps.push({
    id: 'admin-app',
    plugin: 'admin/plugin.server → $firebaseAdminApp',
    status: import.meta.server
      ? firebaseAdminApp
        ? 'ok'
        : 'fail'
      : 'skip',
    detail: import.meta.server
      ? firebaseAdminApp
        ? `name=${(firebaseAdminApp as { name?: string }).name ?? 'admin'}`
        : 'Admin App 未提供（GOOGLE_APPLICATION_CREDENTIALS / emulators 要確認）'
      : 'client では対象外',
  })

  // 2. user-token (session decode)
  steps.push({
    id: 'session-cookie-present',
    plugin: 'Cookie __session',
    status: import.meta.server
      ? sessionCookiePresent
        ? 'ok'
        : 'skip'
      : 'unknown',
    detail: import.meta.server
      ? sessionCookiePresent
        ? '__session Cookie あり'
        : '__session Cookie なし（未ログイン or mint 前）'
      : 'SSR でのみ判定',
  })

  steps.push({
    id: 'decoded-id-token',
    plugin: 'auth/plugin-user-token.server → DECODED_ID_TOKEN',
    status: import.meta.server
      ? !sessionCookieEnabled
        ? 'skip'
        : decodedToken?.uid
          ? 'ok'
          : sessionCookiePresent
            ? 'fail'
            : 'skip'
      : 'skip',
    detail: import.meta.server
      ? decodedToken?.uid
        ? `uid=${decodedToken.uid}, email=${decodedToken.email ?? '?'}`
        : sessionCookiePresent
          ? 'Cookie はあるが decode 失敗（SA / revoke 要確認）'
          : 'decode 対象なし'
      : 'client では対象外',
  })

  // 3. app
  steps.push({
    id: 'firebase-app',
    plugin: 'app/plugin.server|client → $firebaseApp',
    status: firebaseApp ? 'ok' : 'fail',
    detail: firebaseApp
      ? `name=${firebaseApp.name}, projectId=${firebaseApp.options.projectId ?? '?'}`
      : '$firebaseApp 未提供',
  })

  // 4. auth
  steps.push({
    id: 'firebase-auth',
    plugin: 'auth/plugin.server|client → $firebaseAuth',
    status: !authEnabled ? 'skip' : firebaseAuth ? 'ok' : 'fail',
    detail: firebaseAuth
      ? `appName=${firebaseAuth.app.name}, currentUser=${firebaseAuth.currentUser?.uid ?? 'null'}`
      : authEnabled
        ? '$firebaseAuth 未提供'
        : 'auth disabled',
  })

  // 5. emulators
  const emulatorNames = emulators ? Object.keys(emulators) : []
  steps.push({
    id: 'emulators-config',
    plugin: 'emulators/*.plugin（runtimeConfig.public.vuefire.emulators）',
    status: emulatorNames.length > 0 ? 'ok' : 'skip',
    detail:
      emulatorNames.length > 0
        ? emulatorNames
            .map(name => {
              const e = emulators![name]
              return `${name}=${e?.host}:${e?.port}`
            })
            .join(', ')
        : 'emulators 未検出（起動時に hub :4400 が生きていないと無効）',
  })

  steps.push({
    id: 'emulator-env',
    plugin: 'process.env FIREBASE_*_EMULATOR_HOST',
    status: import.meta.server
      ? process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST
        ? 'ok'
        : emulatorNames.length > 0
          ? 'fail'
          : 'skip'
      : 'unknown',
    detail: import.meta.server
      ? [
          `AUTH=${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '-'}`,
          `FIRESTORE=${process.env.FIRESTORE_EMULATOR_HOST ?? '-'}`,
          `STORAGE=${process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '-'}`,
        ].join(', ')
      : 'SSR でのみ判定',
  })

  // 6. authenticate-user
  steps.push({
    id: 'authenticate-user',
    plugin: 'auth/plugin-authenticate-user.server → vuefireUser / customToken',
    status: import.meta.server
      ? !authEnabled
        ? 'skip'
        : payloadUser?.uid || firebaseAuth?.currentUser?.uid
          ? 'ok'
          : decodedToken?.uid
            ? 'fail'
            : 'skip'
      : 'skip',
    detail: import.meta.server
      ? [
          `payload.vuefireUser=${payloadUser?.uid ?? 'null'}`,
          `UserSymbol=${userFromSymbol?.uid ?? 'null'}`,
          `auth.currentUser=${firebaseAuth?.currentUser?.uid ?? 'null'}`,
        ].join(', ')
      : 'client では対象外（client は auth plugin + mint-cookie）',
  })

  // client-only hints
  steps.push({
    id: 'mint-cookie-client',
    plugin: 'auth/plugin-mint-cookie.client',
    status: import.meta.client
      ? sessionCookieEnabled
        ? 'unknown'
        : 'skip'
      : 'skip',
    detail: import.meta.client
      ? sessionCookieEnabled
        ? 'クライアントで onIdTokenChanged → POST /api/__session（実行有無はネットワークで確認）'
        : 'sessionCookie 無効のためスキップ'
      : 'SSR では未実行',
  })

  const summary = {
    ok: steps.filter(s => s.status === 'ok').length,
    fail: steps.filter(s => s.status === 'fail').length,
    skip: steps.filter(s => s.status === 'skip').length,
    unknown: steps.filter(s => s.status === 'unknown').length,
  }

  return {
    side,
    steps,
    summary,
    raw: {
      authEnabled,
      sessionCookieEnabled,
      sessionCookiePresent,
      decodedUid: decodedToken?.uid ?? null,
      payloadVuefireUser: payloadUser,
      userSymbolUid: userFromSymbol?.uid ?? null,
      firebaseAppName: firebaseApp?.name ?? null,
      authCurrentUserUid: firebaseAuth?.currentUser?.uid ?? null,
      emulators,
      configProjectId: config?.projectId ?? null,
    },
  }
}
