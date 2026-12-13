import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import handleSession from '../src/layer/server/api/__session.post'

const auth = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  createSessionCookie: vi.fn(),
}))

vi.mock('firebase-admin/auth', () => ({ getAuth: () => auth }))
vi.mock('vuefire/server', () => ({ ensureAdminApp: vi.fn() }))

function sessionEvent(body: object) {
  const request = Object.assign(new IncomingMessage(new Socket()), {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: '__session=existing' },
    body: JSON.stringify(body),
  })
  return createEvent(request, new ServerResponse(request))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('useRuntimeConfig', () => ({ public: {}, vuefire: {} }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
])('検証で %s が発生したときは 401 を返し、既存 Cookie を保持する', async (code) => {
  auth.verifyIdToken.mockRejectedValue({ code })
  const event = sessionEvent({ token: 'rejected' })

  await handleSession(event)

  expect(event.node.res.statusCode).toBe(401)
  expect(event.node.res.getHeader('set-cookie')).toBeUndefined()
  expect(auth.createSessionCookie).not.toHaveBeenCalled()
})

it('発行から 5 分を過ぎたトークンには 301 を返す', async () => {
  auth.verifyIdToken.mockResolvedValue({ iat: Math.floor(Date.now() / 1000) - 301 })
  const event = sessionEvent({ token: 'old' })

  await handleSession(event)

  expect(event.node.res.statusCode).toBe(301)
  expect(event.node.res.getHeader('set-cookie')).toBeUndefined()
  expect(auth.createSessionCookie).not.toHaveBeenCalled()
})

it('発行に成功したときは 201 を返し、有効期間が 5 日の Cookie を設定する', async () => {
  auth.verifyIdToken.mockResolvedValue({ iat: Math.floor(Date.now() / 1000) })
  auth.createSessionCookie.mockResolvedValue('new-session')
  const event = sessionEvent({ token: 'fresh' })

  await handleSession(event)

  expect(auth.createSessionCookie).toHaveBeenCalledWith('fresh', { expiresIn: 432_000_000 })
  expect(event.node.res.statusCode).toBe(201)
  expect(event.node.res.getHeader('set-cookie')).toBe(
    '__session=new-session; Max-Age=432000; Path=/; HttpOnly; Secure; SameSite=Lax',
  )
})

it('トークンのない POST は 204 を返し、設定したパスとドメインの Cookie を削除する', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {},
    vuefire: { auth: { sessionCookie: { path: '/app', domain: 'example.test' } } },
  }))
  const event = sessionEvent({})

  await handleSession(event)

  expect(event.node.res.statusCode).toBe(204)
  expect(event.node.res.getHeader('set-cookie')).toBe(
    '__session=; Max-Age=0; Domain=example.test; Path=/app; HttpOnly; Secure; SameSite=Lax',
  )
  expect(auth.verifyIdToken).not.toHaveBeenCalled()
})

it('想定外の検証エラーは呼び出し元に伝え、Cookie を保持する', async () => {
  const error = Object.assign(new Error('Invalid argument'), { code: 'auth/argument-error' })
  auth.verifyIdToken.mockRejectedValue(error)
  const event = sessionEvent({ token: 'invalid' })

  await expect(handleSession(event)).rejects.toBe(error)
  expect(event.node.res.getHeader('set-cookie')).toBeUndefined()
})

it('セッション発行の失敗は 401 を返し、既存 Cookie を保持する', async () => {
  auth.verifyIdToken.mockResolvedValue({ iat: Math.floor(Date.now() / 1000) })
  auth.createSessionCookie.mockRejectedValue({ code: 'auth/id-token-expired' })
  const event = sessionEvent({ token: 'expired-during-mint' })

  await handleSession(event)

  expect(event.node.res.statusCode).toBe(401)
  expect(event.node.res.getHeader('set-cookie')).toBeUndefined()
})
