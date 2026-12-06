import type { Firestore } from 'firebase-admin/firestore'
import { expect, it, vi } from 'vitest'
import { setDebugUserRole } from '../src/layer/server/utils/debug-test-admin'

const uid = 'current-user'

function fixture({ exists = true, role = 'user' } = {}) {
  const profile = {}
  const transaction = {
    get: vi.fn(async () => ({ exists, get: () => role })),
    update: vi.fn(),
  }
  const db = {
    collection: (path: string) => {
      expect(path).toBe('users')
      return { doc: (id: string) => {
        expect(id).toBe(uid)
        return profile
      } }
    },
    runTransaction: async (handler: (tx: typeof transaction) => Promise<unknown>) => handler(transaction),
  }
  const changeRole = (nextRole: 'admin' | 'user') => setDebugUserRole(db as unknown as Firestore, uid, nextRole)

  return { profile, transaction, changeRole }
}

it.each([
  { role: 'user', nextRole: 'admin' as const },
  { role: 'admin', nextRole: 'user' as const },
])('updates only the role and timestamp when changing from $role to $nextRole', async ({ role, nextRole }) => {
  const { profile, transaction, changeRole } = fixture({ role })

  await expect(changeRole(nextRole)).resolves.toBe(true)
  expect(transaction.update).toHaveBeenCalledExactlyOnceWith(profile, {
    role: nextRole,
    updatedAt: expect.anything(),
  })
})

it('does not create a profile for a missing user', async () => {
  const { transaction, changeRole } = fixture({ exists: false })

  await expect(changeRole('admin')).resolves.toBe(false)
  expect(transaction.update).not.toHaveBeenCalled()
})

it('does not rewrite a profile already set to the requested role', async () => {
  const { transaction, changeRole } = fixture({ role: 'admin' })

  await expect(changeRole('admin')).resolves.toBe(true)
  expect(transaction.update).not.toHaveBeenCalled()
})
