import type { User } from 'firebase/auth'
import type { Firestore } from 'firebase/firestore'
import { beforeEach, expect, test, vi } from 'vitest'
import { createOwnProfile } from '../src/layer/app/utils/create-own-profile'

const transaction = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  doc: (_db: Firestore, ...segments: string[]) => segments.join('/'),
  runTransaction: (_db: Firestore, run: (tx: typeof transaction) => unknown) => run(transaction),
  serverTimestamp: () => 'server-time',
}))

const firestore = {} as Firestore
const user = { uid: 'owner', email: 'owner@example.test', displayName: 'Owner' } as User

beforeEach(() => vi.resetAllMocks())

test('creates a normal user profile when it is absent', async () => {
  transaction.get.mockResolvedValue({ exists: () => false })
  await createOwnProfile(firestore, user)
  expect(transaction.set).toHaveBeenCalledWith('users/owner', {
    uid: 'owner', email: 'owner@example.test', displayName: 'Owner',
    role: 'user', createdAt: 'server-time', updatedAt: 'server-time',
  })
})

test('does not overwrite a profile created by a parallel sign-in', async () => {
  transaction.get.mockResolvedValue({ exists: () => true })
  await createOwnProfile(firestore, user)
  expect(transaction.set).not.toHaveBeenCalled()
})

test('does not attempt to write after a permission error', async () => {
  const denied = Object.assign(new Error('Denied'), { code: 'permission-denied' })
  transaction.get.mockRejectedValue(denied)
  await expect(createOwnProfile(firestore, user)).rejects.toBe(denied)
  expect(transaction.set).not.toHaveBeenCalled()
})
