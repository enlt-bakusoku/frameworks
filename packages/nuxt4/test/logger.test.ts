import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createBakusokuLogger } from '../src/layer/app/utils/logger'
import { createBakusokuServerLogger } from '../src/layer/server/utils/logger'

vi.mock('nuxt/app', () => ({
  useRuntimeConfig: () => ({
    public: {},
  }),
}))

describe('createBakusokuLogger', () => {
  const originalEnv = process.env.NODE_ENV
  const originalLogLevel = process.env.LOG_LEVEL

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    process.env.NODE_ENV = originalEnv
    process.env.LOG_LEVEL = originalLogLevel
  })

  it('respects log level threshold (warn filters out debug and info)', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const logger = createBakusokuLogger({ tag: 'test', level: 'warn' })

    logger.debug('debug message')
    logger.info('info message')
    expect(debugSpy).not.toHaveBeenCalled()
    expect(infoSpy).not.toHaveBeenCalled()

    logger.warn('warn message')
    logger.error('error message')
    expect(warnSpy).toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalled()
  })

  it('masks sensitive keys in logged data', () => {
    let captured = ''
    vi.spyOn(console, 'info').mockImplementation((...args) => {
      captured = JSON.stringify(args)
    })

    const logger = createBakusokuLogger({ tag: 'auth', level: 'debug' })
    logger.info('user login', {
      email: 'user@example.com',
      password: 'super-secret-password',
      token: 'jwt-token-12345',
      profile: {
        apiKey: 'key-xyz',
        displayName: 'Taro',
      },
    })

    expect(captured).toContain('user@example.com')
    expect(captured).toContain('Taro')
    expect(captured).not.toContain('super-secret-password')
    expect(captured).not.toContain('jwt-token-12345')
    expect(captured).not.toContain('key-xyz')
    expect(captured).toContain('***')
  })

  it('creates child logger with tag using withTag', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const parent = createBakusokuLogger({ tag: 'parent', level: 'warn' })
    const child = parent.withTag('child')

    child.warn('child warning')
    expect(warnSpy).toHaveBeenCalled()
    const callArgs = warnSpy.mock.calls[0]
    expect(callArgs[0]).toContain('[child]')
  })
})

describe('createBakusokuServerLogger (Cloud Logging structured JSON)', () => {
  const originalEnv = process.env.NODE_ENV

  afterEach(() => {
    process.env.NODE_ENV = originalEnv
  })

  it('outputs single-line structured JSON with severity in production', () => {
    process.env.NODE_ENV = 'production'
    let outputLine = ''
    vi.spyOn(console, 'error').mockImplementation((line) => {
      outputLine = String(line)
    })

    const logger = createBakusokuServerLogger({ tag: 'api', level: 'error' })
    const err = new Error('Database connection failed')
    logger.error('Query failed', err, { queryId: 'q-123', secretKey: 'secret-val' })

    expect(outputLine).toBeTruthy()
    const parsed = JSON.parse(outputLine)
    expect(parsed.severity).toBe('ERROR')
    expect(parsed.message).toBe('[api] Query failed')
    expect(parsed.tag).toBe('api')
    expect(parsed.timestamp).toBeTruthy()
    expect(parsed.error?.message).toBe('Database connection failed')
    expect(parsed.data?.queryId).toBe('q-123')
    expect(parsed.data?.secretKey).toBe('***')
  })

  it('outputs INFO severity in production for info logs', () => {
    process.env.NODE_ENV = 'production'
    let outputLine = ''
    vi.spyOn(console, 'log').mockImplementation((line) => {
      outputLine = String(line)
    })

    const logger = createBakusokuServerLogger({ tag: 'jobs', level: 'info' })
    logger.info('Daily aggregation completed', { processedCount: 42 })

    expect(outputLine).toBeTruthy()
    const parsed = JSON.parse(outputLine)
    expect(parsed.severity).toBe('INFO')
    expect(parsed.message).toBe('[jobs] Daily aggregation completed')
    expect(parsed.data?.processedCount).toBe(42)
  })
})
