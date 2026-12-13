import { describe, expect, it } from 'vitest'
import {
  ID_TOKEN_MAX_AGE_SECONDS,
  isExpectedIdTokenVerifyError,
  isIdTokenTooOld,
  isJwtExpired,
  readJwtTimestamp,
  readSessionIdToken,
} from './session-mint'

function unsignedJwt(payload: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const body = btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
  return `header.${body}.signature`
}

describe('readSessionIdToken', () => {
  it('文字列のトークンだけを返す', () => {
    expect(readSessionIdToken({ token: 'abc' })).toBe('abc')
    expect(readSessionIdToken({ token: '' })).toBeNull()
    expect(readSessionIdToken({ token: null })).toBeNull()
    expect(readSessionIdToken(null)).toBeNull()
    expect(readSessionIdToken({})).toBeNull()
  })
})

describe('isExpectedIdTokenVerifyError', () => {
  it('期限切れは想定内', () => {
    expect(isExpectedIdTokenVerifyError({ code: 'auth/id-token-expired' })).toBe(true)
    expect(isExpectedIdTokenVerifyError({ code: 'auth/id-token-revoked' })).toBe(true)
  })

  it('署名不正は想定外', () => {
    expect(isExpectedIdTokenVerifyError({ code: 'auth/argument-error' })).toBe(false)
    expect(isExpectedIdTokenVerifyError(new Error('boom'))).toBe(false)
    expect(isExpectedIdTokenVerifyError(null)).toBe(false)
  })
})

describe('isIdTokenTooOld', () => {
  it('5分を超えた iat だけを古いとみなす', () => {
    const issuedAt = 1_000
    const within = (issuedAt + ID_TOKEN_MAX_AGE_SECONDS) * 1000
    const past = (issuedAt + ID_TOKEN_MAX_AGE_SECONDS + 1) * 1000
    expect(isIdTokenTooOld(issuedAt, within)).toBe(false)
    expect(isIdTokenTooOld(issuedAt, past)).toBe(true)
  })
})

describe('readJwtTimestamp', () => {
  it('exp を読み、壊れたトークンは null', () => {
    expect(readJwtTimestamp(unsignedJwt({ exp: 1_700_000_000 }), 'exp')).toBe(1_700_000_000)
    expect(readJwtTimestamp(unsignedJwt({ name: '太郎', exp: 10 }), 'exp')).toBe(10)
    expect(readJwtTimestamp('not-a-jwt', 'exp')).toBeNull()
    expect(readJwtTimestamp(unsignedJwt({ name: '太郎' }), 'exp')).toBeNull()
  })

  it('exp を過ぎたトークンを期限切れと判定する', () => {
    const token = unsignedJwt({ exp: 100 })
    expect(isJwtExpired(token, 100 * 1000)).toBe(true)
    expect(isJwtExpired(token, 99 * 1000)).toBe(false)
    expect(isJwtExpired('not-a-jwt', 0)).toBe(false)
  })
})
