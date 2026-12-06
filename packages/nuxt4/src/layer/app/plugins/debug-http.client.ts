import { defineNuxtPlugin, useRuntimeConfig } from 'nuxt/app'
import { isBakusokuDebugEnabled } from '../utils/is-debug-enabled'
import { maskSecrets, serializeDebugBody } from '../utils/mask-secrets'
import { useBakusokuDebugStore } from '../stores/debug'

type DebugFetchOptions = {
  method?: string
  body?: unknown
  headers?: HeadersInit
  _bakusokuDebugStart?: number
}

/** リクエスト入力からログ用の URL を取得する。 */
function resolveUrl(request: RequestInfo | URL | string): string {
  if (typeof request === 'string') {
    return request
  }
  if (request instanceof URL) {
    return request.toString()
  }
  if (typeof Request !== 'undefined' && request instanceof Request) {
    return request.url
  }
  return String(request)
}

/** リクエスト入力とオプションから HTTP メソッドを取得する。 */
function resolveMethod(
  request: RequestInfo | URL | string,
  options: DebugFetchOptions,
): string {
  if (options.method) {
    return String(options.method).toUpperCase()
  }
  if (typeof Request !== 'undefined' && request instanceof Request) {
    return request.method.toUpperCase()
  }
  return 'GET'
}

/** ヘッダーをログに記録できるオブジェクト形式に整える。 */
function normalizeHeaders(
  headers: HeadersInit | undefined,
): Record<string, string> | undefined {
  if (!headers) {
    return undefined
  }

  const raw: Record<string, string> = {}
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      raw[key] = value
    })
  }
  else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      raw[key] = value
    }
  }
  else {
    Object.assign(raw, headers)
  }

  return maskSecrets(raw) as Record<string, string>
}

/** HTTP エラーからレスポンス本文を取り出す。 */
function extractErrorPayload(error: unknown): unknown {
  if (!error || typeof error !== 'object') {
    return undefined
  }
  const data = (error as { data?: unknown }).data
  return data !== undefined ? serializeDebugBody(data) : undefined
}

/**
 * 開発時のみ $fetch をラップし、API リクエストをデバッグストアへ記録する。
 */
export default defineNuxtPlugin({
  name: 'bakusoku-debug-http',
  enforce: 'pre',
  /** HTTP リクエストの結果を記録するためのフックを登録する。 */
  setup() {
    if (!isBakusokuDebugEnabled(useRuntimeConfig())) {
      return
    }

    const originalFetch = globalThis.$fetch
    if (!originalFetch || typeof originalFetch.create !== 'function') {
      return
    }

    globalThis.$fetch = originalFetch.create({
      /** 経過時間を計測するためにリクエスト開始時刻を記録する。 */
      onRequest({ options }) {
        const opts = options as DebugFetchOptions
        opts._bakusokuDebugStart = Date.now()
      },
      /** 正常な応答の内容と所要時間をデバッグ履歴に記録する。 */
      onResponse({ request, response, options }) {
        const debugStore = useBakusokuDebugStore()
        const opts = options as DebugFetchOptions
        const started = opts._bakusokuDebugStart
        const durationMs = started != null ? Date.now() - started : 0

        debugStore.recordHttp({
          method: resolveMethod(request, opts),
          url: resolveUrl(request),
          status: response.status,
          durationMs,
          requestBody: serializeDebugBody(opts.body),
          responseBody: serializeDebugBody(response._data),
          requestHeaders: normalizeHeaders(opts.headers),
        })
      },
      /** HTTP エラー応答のステータスと内容を記録する。 */
      onResponseError({ request, response, options, error }) {
        const debugStore = useBakusokuDebugStore()
        const opts = options as DebugFetchOptions
        const started = opts._bakusokuDebugStart
        const durationMs = started != null ? Date.now() - started : 0

        debugStore.recordHttp({
          method: resolveMethod(request, opts),
          url: resolveUrl(request),
          status: response?.status ?? null,
          durationMs,
          requestBody: serializeDebugBody(opts.body),
          responseBody:
            serializeDebugBody(response?._data) ?? extractErrorPayload(error),
          requestHeaders: normalizeHeaders(opts.headers),
          error: error instanceof Error ? error.message : String(error ?? 'request failed'),
        })
      },
      /** レスポンス受信前の通信エラーをデバッグ履歴に記録する。 */
      onRequestError({ request, options, error }) {
        const debugStore = useBakusokuDebugStore()
        const opts = options as DebugFetchOptions
        const started = opts._bakusokuDebugStart
        const durationMs = started != null ? Date.now() - started : 0

        debugStore.recordHttp({
          method: resolveMethod(request, opts),
          url: resolveUrl(request),
          status: null,
          durationMs,
          requestBody: serializeDebugBody(opts.body),
          requestHeaders: normalizeHeaders(opts.headers),
          error: error instanceof Error ? error.message : String(error ?? 'request error'),
        })
      },
    })
  },
})
