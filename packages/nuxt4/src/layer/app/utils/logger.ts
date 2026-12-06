import { useRuntimeConfig } from 'nuxt/app'
import { isBakusokuDebugEnabled } from './is-debug-enabled'
import { maskSecrets } from './mask-secrets'
import { useBakusokuDebugStore, type DebugLogLevel } from '../stores/debug'

export type BakusokuLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent'

const LEVEL_WEIGHTS: Record<BakusokuLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 50,
}

const CLOUD_LOGGING_SEVERITY: Record<DebugLogLevel, string> = {
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
}

export interface BakusokuLoggerOptions {
  tag?: string
  level?: BakusokuLogLevel
}

export interface BakusokuLogger {
  debug(message: string, data?: unknown): void
  info(message: string, data?: unknown): void
  warn(message: string, data?: unknown): void
  error(message: string, errorOrData?: unknown, data?: unknown): void
  withTag(tag: string): BakusokuLogger
}

/** 設定を参照して出力対象となる最低ログレベルを決める。 */
function resolveThresholdLevel(): BakusokuLogLevel {
  try {
    const config = typeof useRuntimeConfig === 'function' ? useRuntimeConfig() : undefined
    if (import.meta.client) {
      if (config?.public?.logLevel) {
        return config.public.logLevel as BakusokuLogLevel
      }
      return isBakusokuDebugEnabled(config) ? 'debug' : 'warn'
    }
    if (config?.logLevel) {
      return config.logLevel as BakusokuLogLevel
    }
  } catch {
    // Nuxt context 外（ユニットテスト等）
  }

  if (typeof process !== 'undefined' && process.env) {
    if (process.env.LOG_LEVEL) {
      return process.env.LOG_LEVEL as BakusokuLogLevel
    }
    if (process.env.NODE_ENV === 'production') {
      return import.meta.client ? 'warn' : 'info'
    }
  }

  return 'debug'
}

/** ログの引数から例外情報と付加データを取り出す。 */
function extractErrorAndData(
  errorOrData?: unknown,
  data?: unknown,
): { errorObj?: Error | Record<string, unknown>; metaData?: unknown } {
  if (errorOrData === undefined) {
    return { errorObj: undefined, metaData: data }
  }
  if (errorOrData instanceof Error) {
    return { errorObj: errorOrData, metaData: data }
  }
  if (
    errorOrData
    && typeof errorOrData === 'object'
    && ('message' in errorOrData || 'stack' in errorOrData || 'code' in errorOrData)
  ) {
    return { errorObj: errorOrData as Record<string, unknown>, metaData: data }
  }
  return { errorObj: undefined, metaData: errorOrData }
}

/** レベル判定と実行環境ごとの出力処理を備えたロガーを作る。 */
export function createBakusokuLogger(options: BakusokuLoggerOptions = {}): BakusokuLogger {
  const tag = options.tag

  /** 指定レベルのログが現在の出力条件を満たすか判定する。 */
  function shouldLog(level: BakusokuLogLevel): boolean {
    const threshold = options.level ?? resolveThresholdLevel()
    return LEVEL_WEIGHTS[level] >= LEVEL_WEIGHTS[threshold]
  }

  /** ログをサーバー側の出力形式に整えて記録する。 */
  function emitServer(
    level: DebugLogLevel,
    message: string,
    maskedData?: unknown,
    errorObj?: Error | Record<string, unknown>,
  ) {
    const isProd = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production'

    if (isProd) {
      // Cloud Logging 構造化 JSON
      const entry: Record<string, unknown> = {
        severity: CLOUD_LOGGING_SEVERITY[level],
        message: tag ? `[${tag}] ${message}` : message,
        timestamp: new Date().toISOString(),
      }
      if (tag) entry.tag = tag
      if (maskedData !== undefined) entry.data = maskedData
      if (errorObj) {
        entry.error = {
          name: (errorObj as Error).name || 'Error',
          message: (errorObj as Error).message || String(errorObj),
          stack: (errorObj as Error).stack,
          code: (errorObj as { code?: string }).code,
        }
      }
      const line = JSON.stringify(entry)
      if (level === 'error') {
        console.error(line)
      } else if (level === 'warn') {
        console.warn(line)
      } else {
        console.log(line)
      }
    } else {
      // 開発環境: 読みやすいコンソール出力
      const time = new Date().toISOString().split('T')[1]?.slice(0, 8) || ''
      const prefix = `[${time}] [${level.toUpperCase()}]${tag ? ` [${tag}]` : ''} ${message}`
      const args: unknown[] = [prefix]
      if (maskedData !== undefined) args.push(maskedData)
      if (errorObj) args.push(errorObj)

      if (level === 'error') {
        console.error(...args)
      } else if (level === 'warn') {
        console.warn(...args)
      } else if (level === 'info') {
        console.info(...args)
      } else {
        console.debug(...args)
      }
    }
  }

  /** ログをブラウザーに出力し、デバッグ表示に必要な情報も記録する。 */
  function emitClient(
    level: DebugLogLevel,
    message: string,
    maskedData?: unknown,
    errorObj?: Error | Record<string, unknown>,
  ) {
    const prefix = tag ? `[${tag}] ${message}` : message
    const args: unknown[] = [prefix]
    if (maskedData !== undefined) args.push(maskedData)
    if (errorObj) args.push(errorObj)

    if (level === 'error') {
      console.error(...args)
    } else if (level === 'warn') {
      console.warn(...args)
    } else if (level === 'info') {
      console.info(...args)
    } else {
      console.debug(...args)
    }

    // デバッグ画面・DevTools 連携
    try {
      if (isBakusokuDebugEnabled()) {
        const debugStore = useBakusokuDebugStore()
        debugStore.recordLog({
          level,
          tag,
          message,
          data: maskedData,
          error: errorObj ? (errorObj as Error).message || String(errorObj) : undefined,
        })
      }
    } catch {
      // Pinia / Nuxt 初期化前など
    }
  }

  /** ログレベルを確認し、メッセージと付加情報を出力する。 */
  function log(
    level: DebugLogLevel,
    message: string,
    errorOrData?: unknown,
    data?: unknown,
  ) {
    if (!shouldLog(level)) return

    const { errorObj, metaData } = extractErrorAndData(errorOrData, data)
    const maskedData = metaData !== undefined ? maskSecrets(metaData) : undefined

    if (import.meta.server || (typeof window === 'undefined' && typeof process !== 'undefined')) {
      emitServer(level, message, maskedData, errorObj)
    } else {
      emitClient(level, message, maskedData, errorObj)
    }
  }

  return {
    /** デバッグ情報を記録する。 */
    debug(message: string, data?: unknown) {
      log('debug', message, undefined, data)
    },
    /** 通常の実行情報を記録する。 */
    info(message: string, data?: unknown) {
      log('info', message, undefined, data)
    },
    /** 注意が必要な状態を記録する。 */
    warn(message: string, data?: unknown) {
      log('warn', message, undefined, data)
    },
    /** エラーメッセージと、指定された例外や関連情報を記録する。 */
    error(message: string, errorOrData?: unknown, data?: unknown) {
      log('error', message, errorOrData, data)
    },
    /** 指定したタグで出力するロガーを作る。 */
    withTag(newTag: string) {
      return createBakusokuLogger({ ...options, tag: newTag })
    },
  }
}

/** 指定したタグを使うアプリ共通のロガーを取得する。 */
export function useBakusokuLogger(tag?: string): BakusokuLogger {
  return createBakusokuLogger({ tag })
}
