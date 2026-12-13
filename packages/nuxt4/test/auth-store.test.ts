import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBakusokuAuthStore } from '../src/layer/app/stores/auth'

const { getDoc } = vi.hoisted(() => ({ getDoc: vi.fn() }))

vi.mock('nuxt/app', () => ({ useNuxtApp: () => ({}) }))
vi.mock('../src/layer/app/utils/resolve-firestore', () => ({ resolveFirestore: () => ({}) }))
vi.mock('../src/layer/app/utils/debug-firestore', () => ({
  withFirestoreDebug: (_operation: string, _path: string, fetch: () => Promise<unknown>) => fetch(),
}))
vi.mock('firebase/firestore', () => ({
  doc: (_firestore: unknown, _collection: string, uid: string) => uid,
  getDoc,
}))

beforeEach(() => {
  vi.stubGlobal('useBakusokuLogger', () => ({
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }))
  getDoc.mockReset()
})

afterEach(() => {
  setActivePinia(undefined)
  vi.unstubAllGlobals()
})

describe('SSR authentication store', () => {
  it('preserves the existing profile and error when the Firebase uid differs', async () => {
    const auth = useBakusokuAuthStore(createPinia())
    getDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({}) })
    await auth.setupAuthentication({ uid: 'first' })
    getDoc.mockClear()

    await expect(auth.setupAuthentication({ uid: 'second' }))
      .rejects.toThrow('ログイン中のユーザーと表示中のユーザーが一致しません。')

    expect(auth.user).toEqual({ uid: 'first' })
    expect(auth.error).toBeNull()
    expect(getDoc).not.toHaveBeenCalled()
  })

  it('keeps overlapping authentication calls on their original Pinia instances', async () => {
    getDoc.mockImplementation(async (uid: string) => ({
      exists: () => true,
      data: () => ({ displayName: uid }),
    }))
    const first = useBakusokuAuthStore(createPinia())
    const firstSync = first.setupAuthentication({ uid: 'first' })
    const second = useBakusokuAuthStore(createPinia())
    const secondSync = second.setupAuthentication({ uid: 'second' })
    setActivePinia(undefined)

    const [firstProfile, secondProfile] = await Promise.all([firstSync, secondSync])

    expect(firstProfile).toEqual({ uid: 'first', displayName: 'first' })
    expect(secondProfile).toEqual({ uid: 'second', displayName: 'second' })
    expect(first.user).toEqual(firstProfile)
    expect(second.user).toEqual(secondProfile)
  })
})
